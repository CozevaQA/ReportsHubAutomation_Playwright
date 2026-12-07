import * as dotenv from 'dotenv';

dotenv.config();

const testEnv = process.env.environment || 'Stage';

function getRequiredEnvVar(key: string): string {
  const value = process.env[key];
  if (!value || value.trim() === '') {
    throw new Error(`Missing required environment variable: ${key}`);
  }
  return value;
}

export const config = {
  env: testEnv,
  baseUrl: getRequiredEnvVar(`${testEnv}_URL`),
  username: getRequiredEnvVar('CSUser'),
  password: getRequiredEnvVar('CS2Password'),
  customer: getRequiredEnvVar('Customer'),
  refRM: getRequiredEnvVar('Ref_RM'),
  signature: getRequiredEnvVar('signature'),
};