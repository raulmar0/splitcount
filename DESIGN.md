# Splitcount design system

Splitcount is a shared-expense ledger designed from the phone. The first screen answers “Which plan do I need?” with groups, members, currency and a personal balance for each plan. Inside a group, the personal balance, group total, expenses and suggested payments explain what should happen next. Each amount retains its group's currency.

The identity pairs the selected ImageGen **Reparto** symbol with a live **Manrope** Splitcount wordmark. Three mint forms fit around a Y-shaped negative space, suggesting a shared expense divided into equal parts. The transparent PNG is used in the header, desktop sidebar, favicon and app metadata. [Logo provenance and prompts](docs/brand/splitcount-logo.md) identify the selected proposal, transparent refinement and shipped asset. [The earlier Buenpar logo record](docs/brand/logo-prompt.md) remains as history.

The visual foundation continues the **True-black flat** direction, taste-skill seed **1298005779**. Warm near-black surfaces use lightness for elevation; mint controls and restrained status colours establish emphasis. The interface uses no photographic hero, slogans, emoji navigation, rainbow categories, gradients, glass, glows or decorative page-load choreography. Short dialog, menu and action transitions clarify interaction and respect reduced-motion preferences.

## Tokens

The source of truth is `src/styles.css`. Interface colours use semantic custom properties; the light theme overrides them through `:root[data-theme='light']`.

| Role | Dark default | Light option |
| --- | --- | --- |
| Ground | `#10100f` | `#ffffff` |
| Surface | `#191918` | `#f5f5f1` |
| Raised surface | `#252523` | `#edede7` |
| Text | `#f1f0eb` | `#252521` |
| Secondary text | `#b5b5ac` | `#57574f` |
| Metadata and placeholders | `#96968d` | `#64645b` |
| Primary control / accent | `#b4d9c8` | `#315f4e` |
| Primary control text | `#14251d` | `#ffffff` |
| Positive status | `#9db991` | `#4e7044` |
| Destructive/error text | `#e6a29d` | `#a4433c` |

Signed balances pair a plus sign with the mint accent for money to receive and a minus sign with red for debts. Zero balances and transfer amounts stay neutral. Personal summaries use a text label in place of the sign.

## Phone layout and navigation

The base stylesheet targets 320–430px phones with 16px page gutters. The sticky home header pairs the symbol and **Tus grupos** with a shortcut to **Ajustes**. Below the title, **Crear grupo** stands out on the right and **Unirme con enlace** sits on the left. Inside a group the header holds Back, a tappable group title and Share. A fixed bottom bar keeps the primary action above the safe area.

**Tus grupos** uses a single list with a member count, currency and local/shared status below the group name. Each personal balance aligns to the right. A left swipe or long press reveals archive and delete actions. **Ajustes** shows current values in rows that expand one at a time. **Moneda** switches the display between MXN, USD and EUR while preserving each group's original currency.

The personal balance stays above both tabs. **Gastos** places the group total beside the bottom action. Search, filters and ordering slide in below the tabs. A compact dialog shows an expense's note, split and actions. **Saldos** lists the entire group's pending transfers above net balances. A payment or person opens a read-only list of that person's movements. The × clears this filter. Payment history stays accessible beside the pending count.

Expense entry starts with amount, description and payer, then the split selector and participants. Date, category and note sit under **Más detalles**. Text fields signal focus with a change in border color. Validation focuses the relevant field. Exact splits display the remaining amount and allow zero shares when the total matches. Segmented controls have a 34px track and 44px touch targets.

## Progressive enhancements

At **720px**, page gutters become 24px, the group header shows sync status and dialogs have a maximum width of 560px.

At **1100px**, a 232px sidebar adds group and settings shortcuts. The main list and bottom action stay aligned in a column up to 800px wide.

Forms use native modal dialogs. On phones they occupy the viewport; the dialog itself scrolls, its header remains sticky, and the expense flow has a sticky action footer with safe-area spacing. Controls use at least 44px touch targets, and text fields use 16px input text. These patterns require real-device keyboard and viewport checks as part of visual verification.

## Type and shape

Manrope carries the interface. The base scale is 12px metadata, 14px body and labels, 16px section titles and form inputs, 17px group titles, 20px personal balance and 24px home title. Money and changing counts use tabular figures. Text uses sentence case with slight negative tracking on titles and money.

Panels use 10px corners and controls use 6px corners. Circles identify people. Resting panels have no shadows; dropdowns, dialogs and notices use one soft floating-shadow token.

## Behaviour and states

Dark is the default, including before React loads. A valid preference persists as `entre-theme-v1`; missing or blocked storage safely returns dark. Ajustes → Apariencia is the single location for choosing the theme. Dialogs, forms, inputs, custom listboxes, focus rings, selections and placeholders inherit the active theme. Listboxes support keyboard navigation, typeahead, Escape and outside dismissal.

Navigation stores the screen and selected group in browser history. The internal `buenpar` property stays compatible across the rename, as do `entre-state-v1` and `entre-theme-v1` in browser storage. Back closes an open overlay while preserving its group, then follows screen history. Pending writes keep their dialog open. Reload restores a valid saved history route; removed groups resolve to Grupos. Invitations retain unrelated cached groups.

Expense drafts and payment forms retain their original group context. Shared writes wait for server confirmation; failures preserve draft values and expose recovery. Sync errors appear with the group, and local-storage failures offer backup. Shared identities are local display preferences; the invitation link grants edit access. Controls have hover, focus, active and disabled treatments. Reduced-motion preferences remove transitions.

Browser rendering and interaction verification are part of the integration review. This design record alone is not evidence that a screenshot, keyboard check or visual test passed. The phone flows were established in [the mobile design under the earlier Buenpar name](docs/superpowers/specs/2026-10-27-buenpar-mobile-design.md); that specification retains its original name and context. The current identity is Splitcount with the selected Reparto symbol.

Google account controls live in Ajustes → Cuenta and reuse the existing button, profile, status and error vocabulary. Incorporating guest groups uses a confirmation dialog with real groups and examples separated; examples are unselected by default. Account scope is distinct from choosing a member's balance. If the Google session expires in a form, inline sign-in appears above its existing fields, retaining the draft and the same account workspace instead of dismissing the dialog.

Integration review on 2026-10-27 covered browser widths of 320, 360, 390, 768 and 1440px, navigation, full-screen dialogs, exact splits, payments and persisted theme choice. A shared test group was opened in a second browser session, Ana was selected as the local identity, and a new expense of 90 appeared automatically in the first session with its balance updated. The full 144-test suite, production build and whitespace check passed. Physical-device software-keyboard behaviour remains a separate check.

Group creation asks for the group name and members and uses the currency from Settings. For approved accounts, **Guardar en** defaults to **Mi cuenta en la nube**. Badges show the remaining cloud slots and **Ilimitados** for **Local en el dispositivo**. Editing an existing group keeps the description field and currency label. Creating a group or adding people offers **Guardar sin invitar** and **Crear/Guardar e invitar**. Invitations select the recipient before the channel (WhatsApp, SMS or email), with a preview and the existing shared-link permission visible. Mobbin Splitwise flows informed this sequence; no reference screenshots ship in the app.

The separate recovery page uses the same neutral surfaces and mint action, lists only actual stored workspaces, and exports private backups after an explicit click. It never inserts examples or sends storage contents over the network.

## Interface refinements, 2026-10-28

Grupos and Ajustes retain the same resting bottom-navigation appearance; Gasto carries the mint emphasis. aria-current still identifies the current page. Identity selection omits explanatory subtitles and persistence hints. Group descriptions show only actual group content, and the Summary tab is removed. Optional fields and exact shares use short, action-triggered transitions; reduced motion suppresses movement. Settings adds a system/manual language selector with five languages and locale-aware money and dates. Native iOS keyboard accessory controls remain browser-owned; name fields opt out of contact autofill.
