import React, { useEffect, useState } from 'react';
import axios from 'axios';

export default function App() {
    const [companies, setCompanies] = useState([]);
    const [companyId, setCompanyId] = useState('');
    const [industry, setIndustry] = useState('');
    const [results, setResults] = useState([]);
    const [loading, setLoading] = useState(false);

    useEffect(() => {
        axios.get('/api/companies').then(r => setCompanies(r.data.data || []));
    }, []);

    async function findPartners() {
        setLoading(true);
        setResults([]);
        const payload = companyId ? { companyId, topK: 5 } : { industry, topK: 5 };
        const r = await axios.post('/api/find-partners', payload);
        setResults(r.data.data || []);
        setLoading(false);
    }

    return (
        <div style={{ maxWidth: 800, margin: '40px auto', fontFamily: 'system-ui, Arial' }}>
            <h2>B2B Complementary Matchmaking (Local Demo)</h2>

            <div style={{ display: 'grid', gap: 12, gridTemplateColumns: '1fr 1fr' }}>
                <label>
                    <div>Choose a company</div>
                    <select value={companyId} onChange={e => { setCompanyId(e.target.value); }}>
                        <option value="">— (or leave blank) —</option>
                        {companies.map(c => (
                            <option value={c._id} key={c._id}>{c.name} — {c.industry}</option>
                        ))}
                    </select>
                </label>

                <label>
                    <div>Or type an industry</div>
                    <input
                        placeholder="e.g. Real Estate"
                        value={industry}
                        onChange={e => setIndustry(e.target.value)}
                        disabled={!!companyId}
                    />
                </label>
            </div>

            <button onClick={findPartners} style={{ marginTop: 16 }} disabled={loading}>
                {loading ? 'Finding…' : 'Find Complementary Partners'}
            </button>

            <hr style={{ margin: '24px 0' }} />

            {results.length > 0 && (
                <ul>
                    {results.map(r => (
                        <li key={r._id} style={{ marginBottom: 10 }}>
                            <strong>{r.name}</strong> — {r.industry}
                            <div style={{ fontSize: 14, opacity: 0.8 }}>{r.reason}</div>
                        </li>
                    ))}
                </ul>
            )}

            {!loading && results.length === 0 && <div>No results yet.</div>}
        </div>
    );
}
