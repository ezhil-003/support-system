import { logger } from '@support-system/logger';
import config from '@/config/environment.js';

export const appLogger = logger().configure({
  level: config.logLevel,
  pretty: config.isDevelopment,
  serviceName: config.serviceName,
  serviceVersion: config.serviceVersion,
  environment: config.env,
  commitHash: config.commitHash,
  region: config.region,
  instanceId: config.instanceId,
});

export default appLogger;
