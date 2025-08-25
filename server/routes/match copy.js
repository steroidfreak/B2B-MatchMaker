import { Router } from 'express';
import OpenAI from 'openai';
import Company from '../models/Company.js';

const router = Router();

const hasOpenAI = Boolean(process.env.OPENAI_API_KEY);
const client = hasOpenAI ? new OpenAI({ apiKey: process.env.OPENAI_API_KEY }) : null;

// Compact payload to the model
function sanitizeCompany(c) {
    return {
        _id: c._id.toString(),
        name: c.name,
        industry: c.industry || '',
        servicesOffered: Array.isArray(c.servicesOffered) ? c.servicesOffered.slice(0, 10) : [],
        description: (c.description || '').slice(0, 600),
        location: c.location || '',
        size: c.size || ''
    };
}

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

// POST /api/find-partners  body: { companyId?: string, industry?: string, topK?: number }
router.post('/find-partners', async (req, res) => {
    try {
        const { companyId, industry, topK = 5 } = req.body;

        if (!hasOpenAI) {
            return res.status(400).json({ success: false, error: 'Missing OPENAI_API_KEY for gpt-5.' });
        }

        let subject = null;
        if (companyId) {
            subject = await Company.findById(companyId);
            if (!subject) return res.status(404).json({ success: false, error: 'Company not found' });
        }

        const query = subject ? { _id: { $ne: subject._id } } : {};
        const rawCandidates = await Company.find(query).limit(200);
        if (rawCandidates.length === 0) return res.json({ success: true, data: [] });

        const cleanSubject = subject
            ? sanitizeCompany(subject)
            : { name: '(anonymous)', industry: industry || '', description: industry || '' };

        const cleanCandidates = rawCandidates.map(sanitizeCompany);

        // ---- OpenAI call with logging & timing ----
        const t0 = Date.now();
        const ts = new Date().toISOString();
        console.log(
            `[OpenAI][${ts}] -> gpt-5 request | subject="${cleanSubject.name}" | topK=${topK} | candidates=${cleanCandidates.length}`
        );

        const resp = await client.responses.create({
            model: 'gpt-5',
            instructions:
                'You are a B2B matchmaking assistant. Rank COMPLEMENTARY partners (not similar). ' +
                'Return pure JSON ONLY in this shape: {"items":[{"companyId":"<_id>","reason":"<=2 sentences"}]}.',
            input:
                `Subject:\n${JSON.stringify(cleanSubject)}\n\n` +
                `Candidates:\n${JSON.stringify(cleanCandidates)}\n\n` +
                `Return top ${topK} only.`
        });

        const ms = Date.now() - t0;
        console.log('[OpenAI] <- response metadata:', {
            id: resp.id,
            model: resp.model,
            status: resp.status ?? 'ok',
            created: resp.created,
            elapsed_ms: ms
        });

        const text = resp.output_text || '';
        console.log('[OpenAI] output_text (truncated 600 chars):', text.length > 600 ? text.slice(0, 600) + ' …' : text);

        // Parse strict JSON, with minimal rescue if the model wrapped text
        let parsed;
        try {
            parsed = JSON.parse(text);
        } catch {
            const m = text.match(/\{[\s\S]*\}/);
            if (!m) throw new Error('Model did not return JSON.');
            parsed = JSON.parse(m[0]);
        }

        if (!parsed || !Array.isArray(parsed.items)) {
            throw new Error('Unexpected model output shape.');
        }

        const map = new Map(cleanCandidates.map(c => [c._id, c]));
        const results = parsed.items
            .map(it => ({ ...map.get(it.companyId), reason: it.reason }))
            .filter(Boolean);

        return res.json({ success: true, data: results });
    } catch (err) {
        console.error('gpt-5 call failed:', err?.response?.data || err?.message || err);
        return res.status(502).json({
            success: false,
            error: 'OpenAIResponsesError',
            details: err?.response?.data || err?.message || String(err)
        });
    }
});

export default router;
