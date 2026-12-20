/**
 * Instance unique du moteur autonome utilisee par l'application Android.
 */

import { StandaloneEngine, detectStorage } from './engine.ts';
import { createNativeTransport } from './nativeTransport.ts';

export const standalone = new StandaloneEngine({
  transport: createNativeTransport(),
  storage: detectStorage(),
});

export {
  DEFAULT_BOX_URL,
  StandaloneEngine,
  type SavedRouterCredentials,
  type StandaloneEngineOptions,
} from './engine.ts';
export { StandaloneError } from './errors.ts';
