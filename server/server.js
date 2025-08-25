import 'dotenv/config';
import express from 'express';
import mongoose from 'mongoose';
import cors from 'cors';
import matchRouter from './routes/match.js';

const app = express();
app.use(cors());
app.use(express.json());

const PORT = process.env.PORT || 5000;

mongoose.set('strictQuery', true);
mongoose
    .connect(process.env.MONGODB_URI)
    .then(() => console.log('MongoDB connected'))
    .catch(err => console.error('MongoDB error:', err.message));

app.get('/api/health', (req, res) => res.json({ ok: true }));
app.get('/api/ping', (req, res) => res.json({ pong: true }));

app.use('/api', matchRouter); // routes mounted here

app.listen(PORT, () => {
    console.log(`API listening on http://localhost:${PORT}`);
});
