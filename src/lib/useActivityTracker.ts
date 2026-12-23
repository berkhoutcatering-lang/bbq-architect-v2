'use client';

import { useEffect, useRef } from 'react';
import { usePathname } from 'next/navigation';
import { useOrg } from '@/lib/OrgContext';
import { whenIdle } from '@/lib/whenIdle';
import { isTestbezoek } from '@/lib/meten/melden';

// Tracks page visits and logs activity for health score computation
export function useActivityTracker() {
  const pathname = usePathname();
  const { orgId } = useOrg();
  const lastPageRef = useRef<string>('');
  const sessionLoggedRef = useRef(false);

  useEffect(function () {
    if (!orgId || !pathname) return;

    // Skip auth/public pages
    if (pathname.startsWith('/login') || pathname.startsWith('/signup') || pathname.startsWith('/auth') || pathname.startsWith('/q/') || pathname.startsWith('/invite')) {
      return;
    }

    // Don't log the same page twice in a row
    if (lastPageRef.current === pathname) return;
    lastPageRef.current = pathname;
    /* Meteen lezen: straks kan ?test=1 al uit het adres zijn. */
    const test = isTestbezoek();

    // Log page visit (fire-and-forget, non-blocking) — pas als de pagina
    // zelf binnen is, zodat hij niet met haar eigen vragen concurreert.
    whenIdle(function () { fetch('/api/activity', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'page_visit',
        page: pathname,
        organizationId: orgId,
        test,
      }),
      keepalive: true,
    }).catch(function () { /* silent */ }); });
  }, [pathname, orgId]);

  // Log session start once
  useEffect(function () {
    if (!orgId || sessionLoggedRef.current) return;
    sessionLoggedRef.current = true;

    const page = pathname;
    const test = isTestbezoek();
    whenIdle(function () { fetch('/api/activity', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'session_start',
        page,
        organizationId: orgId,
        test,
      }),
      keepalive: true,
    }).catch(function () { /* silent */ }); });
  }, [orgId, pathname]);
}

// Tracks onboarding milestones (call once per milestone)
export function logOnboardingMilestone(organizationId: string, milestone: string, metadata?: Record<string, unknown>) {
  return fetch('/api/onboarding-event', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ milestone, organizationId, metadata: metadata || {} }),
  }).catch(function () { /* silent */ });
}
