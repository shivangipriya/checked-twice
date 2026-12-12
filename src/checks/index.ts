import { Check } from '../model.js';
import { dataChecks } from './data.js';
import { reachChecks } from './reach.js';
import { behaviourChecks } from './behaviour.js';
import { policyChecks } from './policy.js';

export const CHECKS: Check[] = [...dataChecks, ...reachChecks, ...behaviourChecks, ...policyChecks];

export { dataChecks, reachChecks, behaviourChecks, policyChecks };
