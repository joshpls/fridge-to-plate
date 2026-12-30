import express from 'express';
import cors from 'cors';
import { pool } from './config/db.js';
import pantryRoutes from './routes/pantryRoutes.js';
import { errorHandler } from './middleware/errorHandler.js';
import recipeRoutes from './routes/recipeRoutes.js';
import uploadRoutes from './routes/uploadRoutes.js';
import authRoutes from './routes/authRoutes.js';
import adminRoutes from './routes/adminRoutes.js';
import householdRoutes from './routes/householdRoutes.js';
import discoveryRoutes from './routes/discoveryRoutes.js';
import shoppingListRoutes from './routes/shoppingListRoutes.js';
import { tokenBucketLimiter } from './middleware/rateLimiter.js';
import cookieParser from 'cookie-parser';
import { existsSync } from 'fs';
import path from 'path';

const app = express();
app.set('trust proxy', 1);
const PORT = Number(process.env.PORT || 5000);
const HOST = process.env.HOST || '127.0.0.1';
// Docker image: /app/public (Dockerfile copies client build there, cwd=/app).
// Local `npm start` from server/: ../client/dist (server/public holds only uploads).
const clientDistDir = [
    path.resolve(process.cwd(), 'public'),
    path.resolve(process.cwd(), '../client/dist'),
].find((dir) => existsSync(path.join(dir, 'index.html'))) ?? path.resolve(process.cwd(), '../client/dist');

app.use(cors({
    origin: process.env.CLIENT_URL ? process.env.CLIENT_URL.split(',') : [],
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization']
}));
app.use(express.json());
app.use(cookieParser());

app.use('/api', tokenBucketLimiter);

// Routes
app.use('/api/auth', authRoutes);
app.use('/api/discovery', discoveryRoutes)
app.use('/api/pantry', pantryRoutes);
app.use('/api/household', householdRoutes)
app.use('/api/shopping', shoppingListRoutes);
app.use('/api/recipes', recipeRoutes);
app.use('/api/upload', uploadRoutes);
app.use('/api/admin', adminRoutes);
app.use('/uploads', express.static(path.join(process.cwd(), 'public/uploads')));

// This serves the CSS, JS, and images compiled by Vite
app.use(express.static(clientDistDir));

app.get(/.*/, (req, res, next) => {
    if (req.path.startsWith('/api') || req.path.startsWith('/uploads')) {
        return next();
    }
    // Otherwise, serve the React app
    res.sendFile(path.join(clientDistDir, 'index.html'));
});

app.use(errorHandler);

// Startup Verification
(async () => {
  try {
    const client = await pool.connect();
    await client.query('SELECT 1');
    client.release();
    console.log("✅ Database and Server are ready!");
    
    app.listen(PORT, HOST, () => {
      console.log(`🚀 Running at http://${HOST}:${PORT}`);
    });
  } catch (err) {
    console.error("❌ Startup failed:", err);
  }
})();
