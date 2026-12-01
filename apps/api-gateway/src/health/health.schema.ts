import { z } from 'zod';

// Only the exact value '1' asks for the database probe; any other value answers the liveness check alone.
export const dbProbeSchema = z.literal('1');
