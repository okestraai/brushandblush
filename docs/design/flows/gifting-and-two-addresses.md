# Flow: gifting and shipping to two addresses

Extends checkout ([purchase.md §5](purchase.md#5-checkout-checkout)). Two independent options in the **Delivery**
step, which can combine: a gift with a message card and no prices on the slip (CHK-10), and one order split across two
addresses, each with its own tracking (CFG-8, FUL-11).

**Goal:** a long-distance couple orders the same kit for both homes in one checkout; anyone can send a kit as a
surprise without the price showing. Neither option may slow the default path: both are collapsed by default and add
**zero taps** when unused.
**Success measure:** checkout completion rate with options on ≥ rate without; < 2% of split orders hit an address error.

Requirements: CHK-10, CFG-8, FUL-11, CHK-3, CHK-4, FUL-6, FUL-8, ORD-2, STO-2. Edge cases: EC-GRO-05, EC-FUL-06,
EC-CHK-04, EC-OPS-01. Switches: `GIFTING_ENABLED`, `TWO_ADDRESS_SHIPPING_ENABLED`.
Wireframe: [../wireframes/checkout.html](../wireframes/checkout.html) → section "Wave 2: gift and two addresses".

Neither option exists for a download-only cart (no shipment). Downloads in a mixed cart always go to the buyer's email.

---

## 1. Where they sit

```
1 Contact
2 Delivery
   Address (shipment 1)           ← as today
   [ ] Send part of this order to a second address      (CFG-8)
   [ ] This is a gift                                   (CHK-10, per shipment when split)
3 Shipping method                 ← one OptionGroup per shipment
4 Payment                         ← billing address now explicit when gifting or splitting
```

Both checkboxes sit **under** the address form, after *Continue to shipping* is reachable without them. On desktop the
same layout in the left column.

---

## 2. Gift (CHK-10)

`Checkbox` **This is a gift** · hint "We'll add a message card and leave prices off the packing slip."

When ticked, a panel opens (polite announcement "Gift options added"):

| Field | Control | Rules / copy |
|---|---|---|
| Recipient name | The address form's *Full name* is already the recipient; label changes to **Recipient's full name** | — |
| Message card | `textarea`, 4 rows, label "Message for the card (optional)" | 250 characters max, counter "180 left" (polite at 20 left). Line breaks kept (max 6 lines). Emoji: "Emoji won't print on the card. Please use words." shown inline when one is typed; *Continue* blocked until removed |
| From | text input "From (optional)", 40 chars, placeholder "Sam" | Printed as "— Sam" under the message |
| Prices on slip | `Checkbox` **Leave prices off the packing slip**, ticked and editable | Stored as `hidePrices` |
| Card preview | Small card mock: message in the card font, "— Sam" | Updates as they type; `aria-hidden` (the fields are the accessible source) |

Message text check: on *Continue*, the message goes through the server text check (LlmClient, DECISIONS). Refusal:
inline error "We can't print that message. Please reword it." Never quote which word. Check failing (service down):
accept the message and flag it for staff review; no customer-facing delay.

Contact notice (EC-GRO-05), shown in the gift panel: "Tracking and any delivery questions go to you, not the
recipient, so the surprise is safe."

Confirmation, emails and order detail show a `Badge` **Gift** on the shipment and the message as entered.
Order-by cutoffs passed (EC-OPS-01): the shipping step says the real date; gift panel adds "Won't arrive in time? You
can print a gift note from your confirmation page." *(draft; no requirement ID yet, G-20)*.

Analytics: `gift_toggle` (`on`, `shipment`), `gift_message_saved` (`length_band`, `has_from`); never the text.

---

## 3. Two addresses (CFG-8, FUL-11)

`Checkbox` **Send part of this order to a second address** · hint "Great for long-distance dates: one kit each."

Shown only when the cart has **two or more shippable units** (two lines, or one line with quantity ≥ 2). Otherwise
hidden (there's nothing to split), not disabled.

When ticked, the Delivery step becomes two `AddressCard`s:

**Shipment 1** (the address already entered, summarised as an `AddressCard` with *Edit*) and **Shipment 2** (a new
address form; signed-in customers can pick a saved address from a row of `AddressCard`s, with *Add new*). Each card's
heading is the recipient's first name and city once known: "To Alex · Denver".

### What goes where

Below the addresses, "What goes where" — one row per shippable line (compact `DesignTile`, options, quantity):

| Line | Control |
|---|---|
| Quantity 1 | `OptionGroup layout="row"` with the two recipient names: **Sam** · **Alex** |
| Quantity ≥ 2 | Two `QuantityStepper`s, one per address, linked so they always sum to the line quantity ("Sam 1 · Alex 1"). Default: all to shipment 1, except the "one each" shortcut |
| Group pack | Single choice (Sam or Alex): "Group packs ship together." |
| Download | Not listed; a note under the list: "Downloads go to your email." |

Shortcut button when every line has an even quantity or there are exactly 2 units: **One of each to both addresses**
(the long-distance case in one tap).

Validation on *Continue*: each shipment needs at least one item. Error (focus moves to the list):
"Nothing is going to Alex yet. Choose at least one item, or untick the second address."

Supplies: shared supplies (CFG-5 "one paint set") can't be shared across addresses. If a shared set's kits end up at
different addresses, a notice: "Your kits are going to different places, so each address gets its own paint set
(+$12)." The cart's de-dup choice is re-quoted by the server; the UI shows the server's result and price change.

### Shipping method per shipment (step 3)

Two `OptionGroup`s headed "To Sam · Galveston" / "To Alex · Denver", each with its own methods, arrival dates
(including production, FUL-6) and paint ground-only rules (FUL-8). Cheapest pre-selected in both. Totals list
"Shipping (2 parcels) $13.90" with a breakdown on tap.

Address validation (EC-CHK-04) runs per address with the same "Did you mean…" block inside the relevant card.

### Gift with two addresses

When both options are on, *This is a gift* moves inside each shipment card ("Gift for Alex"), so one parcel can be a
gift and the other not. Each has its own message, From and prices-on-slip.

### Billing

Payment step shows "Billing address" with `Checkbox` **Same as Shipment 1**, ticked by default only when no gift is
on shipment 1. (A gift's address is someone else's, so we don't assume it's the buyer's billing address.)

Analytics: `split_shipping_toggle` (`on`), `split_shipping_assign` (`units_1`, `units_2`, `used_shortcut`).

---

## 4. After payment

Confirmation, order emails and `/account/orders/:number` show **one block per shipment**:

> **To Alex · Denver** — Arriving Fri 18 – Tue 22 Dec · Gift
> Sunset pier walk, Full kit, 8×10 · Message card: "Happy 3 years…"
> Tracking: *Track parcel* (appears when shipped)

Each shipment has its own status timeline and tracking link (FUL-11). Order-level status uses the earliest-progress
shipment ("Partly shipped" when one has shipped).

**One address fails at the partner (EC-FUL-06):** that shipment shows `Badge tone="warning"` **Needs a new address**:
"We couldn't deliver to this address. Fix it and we'll send it on. The other parcel isn't affected." *Fix address*
(opens an address sheet; signed in or via the order link). Buyer gets an email with the same copy. The recipient is
never contacted (EC-GRO-05).

Packing slip (partner payload; for commerce): gift shipments print the message card, no prices, and no buyer
address beyond "From: {From name or buyer first name}".

---

## 5. States

| Part | Loading | Error |
|---|---|---|
| Re-quote after split / gift change | Totals "Calculating…", *Pay* disabled (CHK-4) | "Couldn't update delivery costs. *Try again*" |
| Saved addresses | `Skeleton` cards | Fall back to the blank form, no error shown |
| Message check | *Continue* `loading` (≤ 2 s budget) | Service down → accept + staff flag (silent) |

## 6. Accessibility

Checkboxes are real `input type="checkbox"` with labels. Opening a panel moves no focus; it announces. The linked
quantity steppers announce the other address's count ("Alex now gets 1"). Character counter is polite and only
speaks at 20 and 0 left.

## Open questions (owner)

1. Gift message length (250) and whether emoji should be supported by the print partner.
2. Two-address shipping across more than two addresses (PRD says two; spec caps at two).
3. Should a shared supply set at two addresses be split automatically (spec: yes, server re-quotes) or blocked?
