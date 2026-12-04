# Our Children Etsy fulfillment

The owner review queue is at [/admin/our-children](https://organizedmomcollective.com/admin/our-children).
Registration reads listing 4631935819, checks it belongs to the connected shop, and stores the
inventory and personalization check in shop_etsy_listings under our-children. Etsy calls use the
existing OAuth connection. The queue enables import after the check passes.

## Listing configuration

- Size options are 12 × 16 in, 16 × 20 in, 18 × 24 in, 24 × 32 in.
- Primary color options are Black / White, Charcoal / White, Brown / White, Black / Ivory, Charcoal / Ivory, Brown / Ivory.
- How many children? Required dropdown with One child, Two children and Three children.
- Children's names (left to right). Required text, recommended limit 76 characters. Suggested instruction: “Enter one name per child, left to right. Separate names with commas and omit spaces after commas.”
- Family surname. Required text, recommended limit 32 characters. Suggested instruction: “Enter your surname only, exactly as you want it printed.”

The validator checks all 24 enabled combinations and records Etsy property and value IDs.
An unknown variation, incomplete personalization, or missing shipping data holds the transaction for review.
The queue uses the website layout and PDF renderer, including the same print checks.

## Approving orders

1. Import Etsy orders. Review the address, payment state, size, colors and spelling.
2. Save any personalization corrections and generate the production proof.
3. Approve the unpaid Gelato draft. The server rechecks the Etsy receipt and SKU availability.
4. Find the resulting draft in Gelato by reference `omc-etsy-our-children-<transaction_id>`.

The transaction ID is unique. Approval atomically claims the saved revision before the single Gelato
request. A failed or uncertain request stays locked, including an interruption after the claim.
Reconcile by searching Gelato for the transaction reference. Never reset or re-send an uncertain
claim until the existing request has been reconciled. Gelato conversion is a separate owner action.

Apply the Our Children Etsy migration before deploying `shop-our-children-admin`. Deploy
`shop-house-rules-admin` as well so its legacy matching excludes the dedicated Our Children listing.

A database operator can run registration without an interactive owner login using a single-use
token. Generate an expiring random token in SQL, store only the SHA-256 hash of
`our-children-etsy-registration:<token>` in `shop_gelato_lookup_tokens`, and make a server-side
`etsy-listing-register` request with `x-lookup-token`. The function consumes the hash atomically.
This token scope only permits verification and registration of listing 4631935819.
