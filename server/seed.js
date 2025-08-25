import 'dotenv/config';
import mongoose from 'mongoose';
import Company from './models/Company.js';

// (same arrays and helper functions as above)  ↓↓↓
const INDUSTRIES = [
    'Real Estate', 'Domestic Services', 'Food & Beverage', 'Manufacturing', 'Logistics', 'E-commerce',
    'IT Services', 'Marketing', 'Construction', 'Healthcare', 'Education', 'Events', 'Legal', 'Accounting',
    'Travel & Tourism', 'Retail', 'Facilities Management', 'Security Services', 'Cleaning Services', 'HR & Recruitment'
];
const SERVICES_BY_INDUSTRY = {
    'Real Estate': ['Leasing', 'Property Management', 'Valuation', 'Facilities Coordination'],
    'Domestic Services': ['Placement', 'Training', 'Onboarding', 'Housekeeping'],
    'Food & Beverage': ['Dining', 'Catering', 'Private Events', 'Meal Prep'],
    'Manufacturing': ['OEM', 'Private Label', 'Logistics', 'QC/Testing'],
    'Logistics': ['Warehousing', 'Cold Chain', 'Last-mile', 'Freight Forwarding'],
    'E-commerce': ['Online Storefront', 'Fulfilment', 'Customer Support', 'Marketplace Ops'],
    'IT Services': ['System Integration', 'Cloud Migration', 'Helpdesk', 'Custom Dev'],
    'Marketing': ['Branding', 'Performance Ads', 'SEO', 'Content'],
    'Construction': ['Main Contractor', 'Renovation', 'MEP', 'Fit-out'],
    'Healthcare': ['Clinic Ops', 'Home Care', 'Medical Devices', 'Telehealth'],
    'Education': ['Tuition', 'Corporate Training', 'eLearning', 'Curriculum Dev'],
    'Events': ['Event Planning', 'AV Support', 'Booth Fabrication', 'Catering Coord'],
    'Legal': ['Corporate', 'Compliance', 'IP', 'Dispute Resolution'],
    'Accounting': ['Bookkeeping', 'Audit', 'Tax', 'Payroll'],
    'Travel & Tourism': ['Agency', 'MICE', 'Corporate Travel', 'Visa Handling'],
    'Retail': ['Merchandising', 'POS', 'Omnichannel', 'After-sales'],
    'Facilities Management': ['Hard FM', 'Soft FM', 'Energy Mgmt', 'Asset Tracking'],
    'Security Services': ['Manned Guarding', 'CCTV', 'Access Control', 'Patrol'],
    'Cleaning Services': ['Commercial Cleaning', 'Post-reno', 'Disinfection', 'Façade'],
    'HR & Recruitment': ['Permanent Hire', 'Contracting', 'RPO', 'HR Advisory']
};
const LOCATIONS = ['Singapore', 'Johor', 'Batam', 'Kuala Lumpur', 'Penang'];
const SIZES = ['1-10', '11-50', '51-200', '201-500', '501-1000'];
const ADJECTIVES = ['Skyline', 'Bright', 'Swift', 'Prime', 'Vertex', 'Atlas', 'Aurora', 'Summit', 'Harbor', 'Nexus', 'Pioneer', 'Venture', 'Evergreen', 'Bluewave', 'Sunrise', 'Northstar', 'Silverline'];
const SUFFIXES = ['Group', 'Holdings', 'Partners', 'Solutions', 'Industries', 'Services', 'International', 'Logistics', 'Manufacturing', 'Works', 'Labs', 'Studio', 'Collective'];

function pick(arr, n = 1) { const copy = [...arr], out = []; n = Math.min(n, copy.length); for (let i = 0; i < n; i++) { const idx = Math.floor(Math.random() * copy.length); out.push(copy.splice(idx, 1)[0]); } return out; }
const pickOne = arr => arr[Math.floor(Math.random() * arr.length)];
const companyName = industry => `${pickOne(ADJECTIVES)} ${industry.split('&')[0].split(' ')[0]} ${pickOne(SUFFIXES)}`;
const makeDescription = (industry, services) => `${industry} company focusing on ${services.slice(0, 2).join(' & ')} with regional clients. We deliver reliable outcomes with scalable processes and partner-friendly SLAs.`;

function makeCompany() {
    const industry = pickOne(INDUSTRIES);
    const baseServices = SERVICES_BY_INDUSTRY[industry] || ['General Service'];
    const services = pick(baseServices, 2 + Math.floor(Math.random() * Math.min(3, baseServices.length)));
    return {
        name: companyName(industry),
        industry,
        description: makeDescription(industry, services),
        servicesOffered: services,
        location: pickOne(LOCATIONS),
        size: pickOne(SIZES)
    };
}

async function run() {
    await mongoose.connect(process.env.MONGODB_URI);
    await Company.deleteMany({});

    const docs = [
        { name: 'Skyline Property Group', industry: 'Real Estate', description: 'Property sales and management for commercial and residential assets.', servicesOffered: ['Leasing', 'Facilities Coordination'], location: 'Singapore', size: '51-200' },
        { name: 'BrightHome Domestic Services', industry: 'Domestic Services', description: 'Housekeeping and domestic helper placement services.', servicesOffered: ['Placement', 'Training', 'Onboarding'], location: 'Singapore', size: '11-50' },
        { name: 'Fork&Flame Restaurant', industry: 'Food & Beverage', description: 'Casual dining chain with multiple outlets.', servicesOffered: ['Dining', 'Catering'], location: 'Singapore', size: '201-500' },
        { name: 'SteelSpoon Manufacturing', industry: 'Manufacturing', description: 'Cutlery and smallware manufacturer for F&B.', servicesOffered: ['OEM', 'Private Label', 'Logistics'], location: 'Johor', size: '51-200' },
        { name: 'SwiftLog Logistics', industry: 'Logistics', description: 'Regional last-mile and cold chain distribution.', servicesOffered: ['Warehousing', 'Cold Chain', 'Last-mile'], location: 'Singapore', size: '201-500' }
    ];

    while (docs.length < 100) {
        const c = makeCompany();
        if (!docs.some(d => d.name === c.name)) docs.push(c);
    }

    await Company.insertMany(docs);
    console.log(`Seeded companies: ${docs.length}`);
    await mongoose.disconnect();
}

run().catch(e => { console.error(e); process.exit(1); });
