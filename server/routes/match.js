import { Router } from 'express';
import OpenAI from 'openai';
import Company from '../models/Company.js';

const router = Router();

const hasOpenAI = Boolean(process.env.OPENAI_API_KEY);
const client = hasOpenAI ? new OpenAI({ apiKey: process.env.OPENAI_API_KEY }) : null;

/* -------------------------- Config / Tunables -------------------------- */
const MAX_DESC_CHARS = 600;                  // truncate long descriptions
const MAX_SERVICES = 10;                     // limit services sent to the model
const PROMPT_CANDIDATE_LIMIT = 60;           // max candidates per shortlist chunk
const SHORTLIST_TARGET_MULTIPLIER = 3;       // shortlist ~3x final K
const MAX_RETRIES = 2;                       // OpenAI transient error retries
const BACKOFF_MS = 800;                      // backoff base for retries

/* -------------------------- Helpers & Sanitizers ----------------------- */
function sanitizeCompany(c) {
    return {
        _id: c._id.toString(),
        name: c.name,
        industry: c.industry || '',
        servicesOffered: Array.isArray(c.servicesOffered)
            ? c.servicesOffered.slice(0, MAX_SERVICES)
            : [],
        description: (c.description || '').slice(0, MAX_DESC_CHARS),
        location: c.location || '',
        size: c.size || ''
    };
}

// String form optimized for prompt (compact & readable)
function companyLine(c) {
    const services = (c.servicesOffered || []).join(', ');
    const desc = (c.description || '').replace(/\s+/g, ' ').trim();
    return `- ${c._id} | ${c.name} | ${c.industry} | [${services}] | ${desc}`;
}

// Tiny heuristic to pre-rank candidates (keeps better ones for the model)
function scoreHeuristic(subject, cand) {
    const subjInd = (subject.industry || '').toLowerCase();
    const diffIndustry = (cand.industry || '').toLowerCase() !== subjInd ? 1 : 0;

    const subjText = `${subject.description || ''} ${subject.industry || ''}`.toLowerCase();
    const serviceHit = (cand.servicesOffered || []).some(s =>
        subjText.includes(String(s).toLowerCase())
    ) ? 1 : 0;

    // Prefer cross-industry + any lexical signal overlap
    return diffIndustry * 2 + serviceHit;
}

function logStart(tag, payload = {}) {
    const ts = new Date().toISOString();
    console.log(`[${tag}][${ts}]`, payload);
}

async function callOpenAI(payload, tag = 'OpenAI') {
    let attempt = 0;
    while (true) {
        try {
            const t0 = Date.now();
            const resp = await client.responses.create(payload);
            const ms = Date.now() - t0;
            console.log(`[${tag}] <- response`, {
                id: resp.id, model: resp.model, status: resp.status ?? 'ok', elapsed_ms: ms
            });
            return resp;
        } catch (err) {
            attempt++;
            const msg = err?.response?.data || err?.message || String(err);
            console.warn(`[${tag}] error (attempt ${attempt}/${MAX_RETRIES + 1}):`, msg);
            if (attempt > MAX_RETRIES) throw err;
            await new Promise(r => setTimeout(r, BACKOFF_MS * attempt));
        }
    }
}

/* -------------------------- Stage 1: Shortlist ------------------------- */
/**
 * Ask GPT-5 to pick promising candidate IDs (JSON) using a rubric,
 * optionally chunking large candidate lists.
 */
async function shortlistWithModel(subject, candidates, want = 15) {
    // If candidate count is already small, one shot
    if (candidates.length <= PROMPT_CANDIDATE_LIMIT) {
        return shortlistChunk(subject, candidates, want);
    }

    // Otherwise, split into chunks → shortlist each → merge → de-dupe
    const chunks = [];
    for (let i = 0; i < candidates.length; i += PROMPT_CANDIDATE_LIMIT) {
        chunks.push(candidates.slice(i, i + PROMPT_CANDIDATE_LIMIT));
    }

    const perChunk = Math.max(5, Math.ceil(want / chunks.length) + 2);
    const allIds = new Set();

    for (let idx = 0; idx < chunks.length; idx++) {
        const picked = await shortlistChunk(subject, chunks[idx], perChunk, `shortlist#${idx + 1}/${chunks.length}`);
        picked.forEach(id => allIds.add(id));
    }

    // Map IDs back to objects, preserve score via second heuristic pass
    const map = new Map(candidates.map(c => [c._id, c]));
    const merged = Array.from(allIds)
        .map(id => map.get(id))
        .filter(Boolean)
        .sort((a, b) => scoreHeuristic(subject, b) - scoreHeuristic(subject, a));

    return merged.slice(0, want).map(c => c._id);
}

async function shortlistChunk(subject, candidates, want, tag = 'shortlist') {
    const subjectLine = companyLine(subject);
    const candidateLines = candidates.map(companyLine).join('\n');

    const rubric =
        `Pick complementary partners (not similar). Prefer:\n` +
        `• Different industries that typically serve/support the subject's industry.\n` +
        `• Services that address the subject's likely needs or scale.\n` +
        `• Practical fit: geography, size, and offerings alignment.\n` +
        `Avoid: duplicates, purely similar competitors, irrelevant domains.\n`;

    logStart('OpenAI->shortlist', { tag, want, cand_count: candidates.length, subject: subject.name });

    const resp = await callOpenAI(
        {
            model: 'gpt-5',
            instructions:
                `You are a B2B matchmaking assistant.\n` +
                `Task: From the candidate list, select up to ${want} company IDs that are the most complementary partners for the subject company.\n` +
                `Return STRICT JSON only: {"shortlist":["<id1>","<id2>",...]} with valid IDs from the list. No prose.`,
            input:
                `Subject:\n${subjectLine}\n\n` +
                `Candidates (format: "- _id | name | industry | [services] | description"):\n${candidateLines}\n\n` +
                `Rubric:\n${rubric}\n\n` +
                `Select up to ${want} IDs in JSON now.`
        },
        tag
    );

    const text = resp.output_text || '';
    let ids = [];
    try {
        const parsed = JSON.parse(text);
        ids = Array.isArray(parsed.shortlist) ? parsed.shortlist : [];
    } catch {
        const m = text.match(/\{[\s\S]*\}/);
        if (m) {
            try {
                const parsed = JSON.parse(m[0]);
                ids = Array.isArray(parsed.shortlist) ? parsed.shortlist : [];
            } catch { }
        }
    }

    // Filter to known IDs only
    const exist = new Set(candidates.map(c => c._id));
    ids = ids.filter(id => exist.has(id));

    // Fallback to heuristic if model returned empty (rare)
    if (ids.length === 0) {
        ids = candidates
            .slice()
            .sort((a, b) => scoreHeuristic(subject, b) - scoreHeuristic(subject, a))
            .slice(0, want)
            .map(c => c._id);
    }

    console.log(`[shortlist] picked ${ids.length}/${candidates.length}`);
    return ids;
}

/* --------------------- Stage 2: Explanatory Write-up -------------------- */
/**
 * Given a subject and a small set of candidates (IDs), ask GPT-5 to produce
 * a natural-language explanation (no JSON) listing the top K.
 */
async function explainRecommendationsNL(subject, candidateObjs, topK) {
    const subjectLine = companyLine(subject);
    const lines = candidateObjs.map(companyLine).join('\n');

    const guidance =
        `Write clearly to a business user.\n` +
        `- List the TOP ${topK} matches by name.\n` +
        `- For each, 1–2 sentences explaining the complementarity (be specific: services, fit, value).\n` +
        `- Keep it concise and professional. Avoid generic fluff.\n`;

    logStart('OpenAI->explain', { topK, cand_used: candidateObjs.length, subject: subject.name });

    const resp = await callOpenAI(
        {
            model: 'gpt-5',
            instructions:
                `You are a B2B matchmaking assistant. Produce a concise, helpful explanation in natural language.`,
            input:
                `Subject:\n${subjectLine}\n\n` +
                `Candidate details (format: "- _id | name | industry | [services] | description"):\n${lines}\n\n` +
                `${guidance}Return only the prose explanation, no JSON.`
        },
        'explain'
    );

    return resp.output_text || '';
}

// Stream tokens directly to the response while also returning the final text
async function explainRecommendationsNLStream(res, subject, candidateObjs, topK) {
    const subjectLine = companyLine(subject);
    const lines = candidateObjs.map(companyLine).join('\n');

    const guidance =
        `Write clearly to a business user.\n` +
        `- List the TOP ${topK} matches by name.\n` +
        `- For each, 1–2 sentences explaining the complementarity (be specific: services, fit, value).\n` +
        `- Keep it concise and professional. Avoid generic fluff.\n`;

    logStart('OpenAI->explain-stream', { topK, cand_used: candidateObjs.length, subject: subject.name });

    const stream = await client.responses.stream({
        model: 'gpt-5',
        instructions: `You are a B2B matchmaking assistant. Produce a concise, helpful explanation in natural language.`,
        input:
            `Subject:\n${subjectLine}\n\n` +
            `Candidate details (format: "- _id | name | industry | [services] | description"):\n${lines}\n\n` +
            `${guidance}Return only the prose explanation, no JSON.`
    });

    let text = '';
    for await (const event of stream) {
        if (event.type === 'response.output_text.delta') {
            res.write(event.delta);
            // Flush chunk immediately for better streaming behavior
            if (typeof res.flush === 'function') res.flush();
            text += event.delta;
        } else if (event.type === 'response.error') {
            console.warn('[explain-stream] stream error:', event.error);
        }
    }

    // Ensure final response is consumed
    await stream.finalResponse().catch(() => {});
    return text;
}

/* ------------------------------ Routes --------------------------------- */

// GET /api/companies → for dropdown/testing
router.get('/companies', async (req, res) => {
    try {
        const list = await Company.find({}, 'name industry').sort({ name: 1 }).limit(500);
        res.json({ success: true, data: list });
    } catch (e) {
        console.error(e);
        res.status(500).json({ success: false, error: e.message });
    }
});

// POST /api/find-partners  body: { companyId?: string, industry?: string, topK?: number, stream?: boolean }
router.post('/find-partners', async (req, res) => {
    try {
        const { companyId, industry, topK = 5, stream = false } = req.body;

        if (!hasOpenAI) {
            return res.status(400).json({ success: false, error: 'Missing OPENAI_API_KEY for gpt-5.' });
        }

        // Load subject
        let subjectDoc = null;
        if (companyId) {
            subjectDoc = await Company.findById(companyId);
            if (!subjectDoc) return res.status(404).json({ success: false, error: 'Company not found' });
        }

        // Pull candidates (exclude self if subject provided)
        const q = subjectDoc ? { _id: { $ne: subjectDoc._id } } : {};
        const raw = await Company.find(q).limit(500); // pull more if you want; we’ll trim
        if (raw.length === 0) return res.json({ success: true, text: 'No candidate companies found.' });

        const subject = subjectDoc
            ? sanitizeCompany(subjectDoc)
            : { _id: 'subject', name: '(anonymous)', industry: industry || '', description: industry || '', servicesOffered: [] };

        const candidates = raw.map(sanitizeCompany);

        // Pre-rank heuristically & keep decent top slice before LLM work
        const pruned = candidates
            .slice()
            .sort((a, b) => scoreHeuristic(subject, b) - scoreHeuristic(subject, a))
            .slice(0, Math.max(PROMPT_CANDIDATE_LIMIT * 3, topK * 10)); // keep a generous pool

        // Stage 1: Shortlist IDs (JSON), size ≈ topK * multiplier
        const shortlistTarget = Math.min(pruned.length, Math.max(topK * SHORTLIST_TARGET_MULTIPLIER, topK + 5));
        const shortlistedIds = await shortlistWithModel(subject, pruned, shortlistTarget);

        // Map shortlist to full objects
        const byId = new Map(pruned.map(c => [c._id, c]));
        const shortlistedObjs = shortlistedIds.map(id => byId.get(id)).filter(Boolean);

        // If shortlist small (or equal to K), use as-is
        const finalPool = shortlistedObjs.length > 0 ? shortlistedObjs : pruned.slice(0, topK);

        // Stage 2: Ask GPT-5 to produce natural-language explanation (no JSON)
        if (stream) {
            res.setHeader('Content-Type', 'text/plain; charset=utf-8');
            res.setHeader('Cache-Control', 'no-cache');
            res.setHeader('Connection', 'keep-alive');
            res.setHeader('Transfer-Encoding', 'chunked');
            if (typeof res.flushHeaders === 'function') res.flushHeaders();
            await explainRecommendationsNLStream(
                res,
                subject,
                finalPool.slice(0, Math.max(topK * 2, topK + 3)),
                topK
            );
            res.end();
            return;
        } else {
            const text = await explainRecommendationsNL(
                subject,
                finalPool.slice(0, Math.max(topK * 2, topK + 3)),
                topK
            );
            return res.json({ success: true, text });
        }
    } catch (err) {
        console.error('gpt-5 flow failed:', err?.response?.data || err?.message || err);
        return res.status(502).json({
            success: false,
            error: 'OpenAIResponsesError',
            details: err?.response?.data || err?.message || String(err)
        });
    }
});

export default router;
