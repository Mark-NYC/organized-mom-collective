/**
 * Prototype-only households for the responsibility-resource lab (/app/club/lab/ready-for-tomorrow). Not Club samples:
 * they don't appear in any sample picker and nothing else reads them. The Parker family exists so Room Reset can be shown
 * with the brief's working example, Andrew, 8. Every answer here is a made-up profile, labeled as such on the page.
 */
import type { SampleHousehold } from '../club/samples';

export const parker: SampleHousehold = {
  id: 'lab-parker',
  label: 'Prototype: the Parker family',
  shows: 'One parent, Andrew (8) and Lily (5)',
  hidden: true,
  household: {
    id: 'lab-parker',
    displayName: 'The Parker Family',
    preferences: {},
    profileVersion: 1,
    members: [
      { id: 'lab-parker-jen', firstName: 'Jen', kind: 'adult', role: 'parent', isAccountHolder: true },
      { id: 'lab-parker-andrew', firstName: 'Andrew', kind: 'child', role: 'child', birthYear: 2018, birthMonth: 5 },
      { id: 'lab-parker-lily', firstName: 'Lily', kind: 'child', role: 'child', birthYear: 2021, birthMonth: 9 },
    ],
  },
  profile: {
    setupDone: ['week', 'responsibilities', 'growth', 'challenges', 'priority'],
    setupCompleted: true,
    challenges: ['remembering'],
    priority: 'tidying',
    activities: [
      { id: 'lab-parker-a1', category: 'school', memberIds: ['lab-parker-andrew'], days: [1, 2, 3, 4, 5], startsAt: '08:15' },
      { id: 'lab-parker-a2', category: 'sports', name: 'Swim', memberIds: ['lab-parker-andrew'], days: [3] },
    ],
    responsibilities: [
      { id: 'lab-parker-r1', status: 'desired', category: 'cleaning', item: 'tidy-room', ownerIds: ['lab-parker-andrew'], helperIds: [] },
    ],
  },
};

export const ANDREW = 'lab-parker-andrew';
export const LILY = 'lab-parker-lily';
