'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { ShownCourtRequirement } from '@/types';

const COURT_REQUIREMENT_DETAILS_URL = '/courts/requirements.json';

interface CourtRequirementDetails {
  status: 'idle' | 'loading' | 'ready' | 'error';
  requirements: ShownCourtRequirement[];
}

/** Fetches the requirement text the courts page leaves out of its HTML, once it is needed. */
export function useCourtRequirementDetails(needed: boolean) {
  const [details, setDetails] = useState<CourtRequirementDetails>({
    status: 'idle',
    requirements: [],
  });
  const requested = useRef(false);
  const load = useCallback(() => {
    requested.current = true;
    setDetails({ status: 'loading', requirements: [] });
    fetch(COURT_REQUIREMENT_DETAILS_URL)
      .then((response) =>
        response.ok ? response.json() : Promise.reject(new Error(String(response.status))),
      )
      .then((body: { requirements: ShownCourtRequirement[] }) =>
        setDetails({ status: 'ready', requirements: body.requirements }),
      )
      .catch(() => {
        requested.current = false;
        setDetails({ status: 'error', requirements: [] });
      });
  }, []);
  useEffect(() => {
    if (!needed || requested.current) return;
    load();
  }, [needed, load]);
  return { ...details, load };
}
