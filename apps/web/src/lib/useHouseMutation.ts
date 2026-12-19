import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { HouseDetail } from '@hb/shared';
import { errorText } from './errors';

// Every card's mutation returns the whole house. Responses can arrive out of
// order (two cards saved in quick succession), so only the response to the
// most recently started mutation that has come back so far is applied; an
// older one arriving later would drop the newer change from the screen.
let started = 0;
let applied = 0;

export type Mutation = ReturnType<typeof useHouseMutation>;

/** Runs a mutation that returns the new house, shows errors inline. */
export function useHouseMutation(setHouse: (h: HouseDetail) => void) {
  const { t } = useTranslation();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const run = async (fn: () => Promise<HouseDetail>): Promise<boolean> => {
    setBusy(true);
    setError(null);
    const seq = ++started;
    try {
      const house = await fn();
      if (seq > applied) {
        applied = seq;
        setHouse(house);
      }
      return true;
    } catch (e) {
      setError(errorText(t, e));
      return false;
    } finally {
      setBusy(false);
    }
  };
  return { run, busy, error, setError };
}
