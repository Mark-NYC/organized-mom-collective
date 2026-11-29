/**
 * The physical Kids' Responsibility Cards, as far as the repository knows them, crosswalked to the 43-skill library.
 *
 * What the repository holds (and what it doesn't):
 *   - the 4 × 6 in deck's 21 illustrations, #22–#42 (`public/assets/responsibility-cards/illustrations/higher-quality/`),
 *     already mapped to skills by `AGE_GUIDE_CARD_IMAGE_TO_SKILL` (skills.ts) from the age guides;
 *   - the 16 card titles and artwork the website shows (`src/data/responsibilities.ts`, design/responsibilities/);
 *   - NOT the cards' three how-to steps or layouts, which by owner rule never go on the website. So a card's *coverage*
 *     of a skill is known here; whether it teaches the skill *adequately* is not, and needs the print files.
 * Product status: `src/data/responsibility-cards.ts` → `pageUrl: null` ("not on sale yet" in code). The app may name a
 * card but never links to buy, prices or sells it from here (no change to product access or positioning).
 */
import { AGE_GUIDE_CARD_IMAGE_TO_SKILL } from '../family-development/skills';
import { responsibilityCards } from '../../data/responsibility-cards';

export interface DeckCard {
  /** Deck illustration number (#22–#42). */
  deckId: number;
  title: string;
  /** Canonical skill (null: no skill in the library yet). */
  skillId: string | null;
  /** The website's card id (src/data/responsibilities.ts), when the same job is on the site. */
  siteId?: string;
}

/** Titles as the age guides print them (scripts/lib/age-chore-card-config.mjs); #26 and #42 aren't used there. */
export const DECK: readonly DeckCard[] = [
  { deckId: 22, title: 'Brush my teeth', skillId: 'teeth', siteId: 'brush-my-teeth' },
  { deckId: 23, title: 'Get dressed', skillId: 'dressed', siteId: 'get-dressed' },
  { deckId: 24, title: 'Wash my hands', skillId: 'hands', siteId: 'wash-my-hands' },
  { deckId: 25, title: 'Pack my backpack', skillId: 'school-bag', siteId: 'pack-my-backpack' },
  { deckId: 26, title: 'Comb my hair (title assumed from the art)', skillId: null, siteId: 'comb-my-hair' },
  { deckId: 27, title: 'Manage my school things', skillId: 'school-day-prep' },
  { deckId: 28, title: 'Make my bed', skillId: 'bed', siteId: 'make-my-bed' },
  { deckId: 29, title: 'Put my toys away', skillId: 'toys', siteId: 'put-toys-away' },
  { deckId: 30, title: 'Put my clothes away', skillId: 'fold', siteId: 'put-clothes-away' },
  { deckId: 31, title: 'Keep my desk organized', skillId: 'desk', siteId: 'tidy-my-desk' },
  { deckId: 32, title: 'Sweep my floor', skillId: 'sweep', siteId: 'clean-my-floor' },
  { deckId: 33, title: 'Set the table', skillId: 'table', siteId: 'set-the-table' },
  { deckId: 34, title: 'Clear the table', skillId: 'dishes', siteId: 'clear-the-table' },
  { deckId: 35, title: 'Help with laundry', skillId: 'sort', siteId: 'help-with-laundry' },
  { deckId: 36, title: 'Wipe the counters', skillId: 'counters', siteId: 'wipe-the-counters' },
  { deckId: 37, title: 'Take out the trash', skillId: 'trash', siteId: 'take-out-the-trash' },
  { deckId: 38, title: 'Put things back', skillId: 'shared' },
  { deckId: 39, title: 'Tidy the entryway', skillId: 'entryway' },
  { deckId: 40, title: 'Clean the bathroom sink', skillId: 'bath-sink' },
  { deckId: 41, title: 'Feed the pet with help', skillId: 'pet' },
  { deckId: 42, title: 'Unknown (pencil art; purpose not recorded)', skillId: null },
];

// Keep this table and the engine's reviewed crosswalk in step (tested).
export const deckAgreesWithSkills = () => DECK.every((c) => c.skillId === null || AGE_GUIDE_CARD_IMAGE_TO_SKILL[c.deckId] === c.skillId);

export const cardForSkill = (skillId: string) => DECK.find((c) => c.skillId === skillId) ?? null;
export const cardIllustration = (c: DeckCard) => `/assets/responsibility-cards/illustrations/higher-quality/My Responsibility Cards - 4x6 inches (4.25 x 6.25 in) (${c.deckId}).png`;
/** Whether the app may point to buying a card (never from here while there's no product page). */
export const cardsOnSale = () => responsibilityCards.pageUrl !== null;
