import React, { useEffect, useState } from 'react';
import axios from 'axios';

export default function App() {
    const [companies, setCompanies] = useState([]);
    const [companyId, setCompanyId] = useState('');
    const [industry, setIndustry] = useState('');
    const [text, setText] = useState('');
    const [loading, setLoading] = useState(false);

    useEffect(() => {
        axios.get('/api/companies').then(r => setCompanies(r.data.data || []));
    }, []);

    async function findPartners() {
        try {
            setLoading(true);
            setText('');
            const payload = companyId ? { companyId, topK: 5 } : { industry, topK: 5 };
            const r = await axios.post('/api/find-partners', payload);
            setText(r.data.text || '');
        } catch (e) {
            console.error(e);
            const msg = e?.response?.data?.details || e?.response?.data?.error || e.message || 'Unknown error';
            alert('API error: ' + msg);
        } finally {
            setLoading(false);
        }
    }

    return (
        <div style={{ maxWidth: 800, margin: '40px auto', fontFamily: 'system-ui, Arial' }}>
            <h2>B2B Complementary Matchmaking (Local Demo)</h2>

            <div style={{ display: 'grid', gap: 12, gridTemplateColumns: '1fr 1fr' }}>
                <label>
                    <div>Choose a company</div>
                    <select value={companyId} onChange={e => { setCompanyId(e.target.value); setIndustry(''); }}>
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
                        onChange={e => { setIndustry(e.target.value); setCompanyId(''); }}
                    />
                </label>
            </div>

            <button onClick={findPartners} style={{ marginTop: 16 }} disabled={loading}>
                {loading ? 'Finding…' : 'Find Complementary Partners'}
            </button>

            <hr style={{ margin: '24px 0' }} />

            {text ? (
                <pre style={{ whiteSpace: 'pre-wrap', lineHeight: 1.5 }}>{text}</pre>
            ) : (
                !loading && <div>No results yet.</div>
            )}
        </div>
    );
}
