import mongoose from 'mongoose';

const CompanySchema = new mongoose.Schema(
    {
        name: { type: String, required: true },
        industry: { type: String, index: true },
        description: String,
        servicesOffered: [String],
        location: String,
        size: String
    },
    { timestamps: true }
);

export default mongoose.model('Company', CompanySchema);
