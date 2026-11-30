import pg from 'pg';
import config from './config.js';
import { createApp } from './app.js';

const pool = new pg.Pool({ connectionString: config.databaseUrl });
const app = createApp(pool);
const onListening = () => {
  console.log(`Server is running on port ${config.port}`);
};

if (process.argv.slice(2).includes('--qa-loopback')) {
  app.listen(config.port, '127.0.0.1', onListening);
} else {
  app.listen(config.port, onListening);
}
