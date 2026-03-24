import express from 'express';
import dotenv from 'dotenv';
import leadsRouter from './routes/leads';
import webhookRouter from './routes/webhook';
import manageRouter from './routes/manage';
import { startCronJobs } from './workers/cron';

dotenv.config();

const app = express();
app.use(express.json());

// Routes
app.use('/leads', leadsRouter);
app.use('/webhook', webhookRouter);
app.use('/manage', manageRouter);

const PORT = process.env.PORT || 3000;

app.get('/health', (req, res) => {
  res.status(200).json({ status: 'ok' });
});

app.listen(PORT, () => {
  console.log('Server listening on port ' + PORT);

  // Start all cron jobs
  startCronJobs();
});
