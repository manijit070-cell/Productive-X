const express = require('express');
const dotenv = require('dotenv');
const cors = require('cors');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const path = require('path');
const connectDB = require('./config/db');

// Load env vars
dotenv.config();

// Start initial database connection
connectDB();

const app = express();

// 1. Set security HTTP headers
app.use(helmet({
  contentSecurityPolicy: false
}));

// Enable trust proxy so rate limiter gets the real user IP on Vercel
app.set('trust proxy', 1);

// 2. Rate limiting (Prevents DDoS and Brute-force attacks)
const limiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 100, // Limit each IP to 100 requests per window
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: 'Too many requests from this IP, please try again later.' }
});
app.use('/api', limiter);

app.use(express.json({ limit: '2mb' }));
app.use(cors());

// Express 5-safe NoSQL injection sanitizer (caches sanitized query object onto req)
function sanitizeObject(obj) {
  if (!obj || typeof obj !== 'object') return;
  if (Array.isArray(obj)) {
    obj.forEach(sanitizeObject);
    return;
  }
  for (const key of Object.keys(obj)) {
    if (key.startsWith('$') || key.includes('.')) {
      delete obj[key];
    } else {
      sanitizeObject(obj[key]);
    }
  }
}

app.use((req, res, next) => {
  sanitizeObject(req.body);
  sanitizeObject(req.params);
  const sanitizedQuery = req.query;
  sanitizeObject(sanitizedQuery);
  Object.defineProperty(req, 'query', {
    value: sanitizedQuery,
    configurable: true,
    enumerable: true,
    writable: true
  });
  next();
});

// Ensure MongoDB connection is ready on cold starts before API handlers run
app.use('/api', async (req, res, next) => {
  const conn = await connectDB();
  if (!conn) {
    return res.status(503).json({ success: false, message: 'Database connection unavailable' });
  }
  next();
});

// Mount routers
app.use('/api/auth', require('./routes/auth'));
app.use('/api/tasks', require('./routes/tasks'));
app.use('/api/expenses', require('./routes/expenses'));
app.use('/api/goals', require('./routes/goals'));
app.use('/api/habits', require('./routes/habits'));
app.use('/api/notes', require('./routes/notes'));
app.use('/api/dashboard', require('./routes/dashboard'));
app.use('/api/settings', require('./routes/settings'));
app.use('/api/fitness', require('./routes/fitness'));
app.use('/api/ai', require('./routes/ai'));
app.use('/api/automations', require('./routes/automations'));

// Return JSON 404 for unknown API routes
app.use('/api', (req, res) => {
  res.status(404).json({ success: false, message: 'API route not found' });
});

// Serve static files
app.use(express.static(path.join(__dirname, '../client')));

// Global JSON error handler (handles malformed JSON bodies, etc.)
app.use((err, req, res, next) => {
  console.error('Unhandled Server Error:', err);
  if (err.type === 'entity.parse.failed') {
    return res.status(400).json({ success: false, message: 'Invalid JSON payload' });
  }
  res.status(err.status || 500).json({
    success: false,
    message: err.message || 'Internal Server Error'
  });
});

const PORT = process.env.PORT || 5000;

if (require.main === module && process.env.NODE_ENV !== 'production') {
  app.listen(PORT, () => {
    console.log(`Server running in ${process.env.NODE_ENV || 'development'} mode on port ${PORT}`);
  });
}

module.exports = app;
