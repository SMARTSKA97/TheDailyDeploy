#!/usr/bin/env node
import { evaluateDispatchPolicy } from '../src/lib/publishing/dispatch-policy.mjs';

const policy = evaluateDispatchPolicy({
  target: process.env.DEPLOY_TARGET,
  dryRun: process.env.INPUT_DRY_RUN,
  eventName: process.env.GITHUB_EVENT_NAME,
  enableStagingDeploy: process.env.ENABLE_STAGING_DEPLOY,
  enableProductionDeploy: process.env.ENABLE_PRODUCTION_DEPLOY,
});

if (!policy.ok) {
  console.error(`Dispatch policy rejected: ${policy.error}`);
  process.exit(1);
}

console.log(JSON.stringify(policy, null, 2));
