const user = process.env.RABBITMQ_USER ?? 'sixcode';
const password = process.env.RABBITMQ_PASS ?? 'sixcode';
const host = process.env.RABBITMQ_HOST ?? 'localhost';

export const E2E_VHOST = 'sixcode-e2e-test';

process.env.RABBITMQ_URL = `amqp://${user}:${password}@${host}:5672/${E2E_VHOST}`;
process.env.LEADERBOARD_PUSH_INTERVAL_MS = '100';
process.env.WORKER_PORT = process.env.E2E_WORKER_PORT ?? '3911';
process.env.LOGGER = 'file';
