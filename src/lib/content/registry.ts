export interface ContentRegistryEntry {
  key: string;
  defaultValue: string;
  group:
    | "customer_card"
    | "customer_auth"
    | "customer_actions"
    | "customer_expired"
    | "customer_rewards"
    | "cashier_pos"
    | "messages"
    | "landing";
  label: string;
  helpText: string;
  maxLength: number;
  allowedVariables: string[];
  isRichText?: boolean;
  isCore?: boolean;
}

export interface FeatureFlagDef {
  key: string;
  label: string;
  description: string;
  defaultEnabled: boolean;
}

export const CONTENT_REGISTRY: ContentRegistryEntry[] = [
  // Customer Card (locked core labels)
  {
    key: "card.title",
    defaultValue: "Digital Stamp Card",
    group: "customer_card",
    label: "Card Title",
    helpText: "Displayed at the top of the dark stamp card.",
    maxLength: 28,
    allowedVariables: [],
    isCore: true,
  },
  {
    key: "card.reward_unlocked",
    defaultValue: "Reward Unlocked",
    group: "customer_card",
    label: "Reward Unlocked Title",
    helpText: "Shown when customer completes all required stamps.",
    maxLength: 28,
    allowedVariables: [],
    isCore: true,
  },
  {
    key: "card.greeting",
    defaultValue: "Hi, {firstName}",
    group: "customer_card",
    label: "Greeting",
    helpText: "Top header greeting.",
    maxLength: 32,
    allowedVariables: ["firstName"],
    isCore: true,
  },
  {
    key: "card.valid_until",
    defaultValue: "Valid until {date} ({days}d left)",
    group: "customer_card",
    label: "Expiry Line",
    helpText: "Shows expiry date and days left.",
    maxLength: 48,
    allowedVariables: ["date", "days"],
    isCore: true,
  },
  {
    key: "card.starts_next_visit",
    defaultValue: "Starts on your next qualifying visit",
    group: "customer_card",
    label: "Fresh Card Helper",
    helpText: "Shown when a cycle has 0 stamps and no expiry clock yet.",
    maxLength: 48,
    allowedVariables: [],
    isCore: true,
  },
  {
    key: "card.code_caption",
    defaultValue: "Show this to the cashier",
    group: "customer_card",
    label: "Barcode / QR Caption",
    helpText: "Short instruction above the member code.",
    maxLength: 40,
    allowedVariables: [],
    isCore: true,
  },
  {
    key: "card.redeem_caption",
    defaultValue: "Redemption code · Show cashier to claim",
    group: "customer_card",
    label: "Redemption Code Caption",
    helpText: "Shown above code when reward choice is pending.",
    maxLength: 48,
    allowedVariables: [],
    isCore: true,
  },
  {
    key: "card.awaiting_cashier",
    defaultValue: "Awaiting cashier ({count} items)",
    group: "customer_card",
    label: "Awaiting Cashier Badge",
    helpText: "Status while pending redemption.",
    maxLength: 36,
    allowedVariables: ["count"],
    isCore: true,
  },
  {
    key: "card.choose_rewards_btn",
    defaultValue: "Choose your {count} rewards →",
    group: "customer_rewards",
    label: "Choose Rewards Button",
    helpText: "Primary button when card is complete.",
    maxLength: 36,
    allowedVariables: ["count"],
    isCore: true,
  },
  // Customer Expired State
  {
    key: "expired.notice",
    defaultValue: "Your card has expired. Request a new card to keep collecting stamps.",
    group: "customer_expired",
    label: "Expired Card Notice",
    helpText: "Shown inside the card when the cycle has expired or been archived.",
    maxLength: 100,
    allowedVariables: [],
    isCore: true,
  },
  {
    key: "expired.new_card_btn",
    defaultValue: "Get New Card",
    group: "customer_expired",
    label: "Get New Card Button",
    helpText: "Starts a fresh card cycle after expiry.",
    maxLength: 24,
    allowedVariables: [],
    isCore: true,
  },
  // Customer Bottom Action Row (5 sheets)
  {
    key: "action.rewards",
    defaultValue: "Rewards",
    group: "customer_actions",
    label: "Rewards Button",
    helpText: "Bottom bar label.",
    maxLength: 14,
    allowedVariables: [],
    isCore: true,
  },
  {
    key: "action.menu",
    defaultValue: "Menu",
    group: "customer_actions",
    label: "Menu Button",
    helpText: "Bottom bar label.",
    maxLength: 14,
    allowedVariables: [],
  },
  {
    key: "action.swiggy",
    defaultValue: "Swiggy",
    group: "customer_actions",
    label: "Swiggy Button",
    helpText: "Bottom bar label.",
    maxLength: 14,
    allowedVariables: [],
  },
  {
    key: "action.review",
    defaultValue: "Review",
    group: "customer_actions",
    label: "Review Button",
    helpText: "Bottom bar label (Google Reviews is independent of rewards).",
    maxLength: 14,
    allowedVariables: [],
  },
  {
    key: "action.terms",
    defaultValue: "Terms",
    group: "customer_actions",
    label: "Terms Button",
    helpText: "Always-visible Terms button label.",
    maxLength: 14,
    allowedVariables: [],
    isCore: true,
  },
  // Customer Auth
  {
    key: "auth.join_tab",
    defaultValue: "Join Card",
    group: "customer_auth",
    label: "Join Tab",
    helpText: "Registration tab label.",
    maxLength: 20,
    allowedVariables: [],
  },
  {
    key: "auth.login_tab",
    defaultValue: "Member Login",
    group: "customer_auth",
    label: "Login Tab",
    helpText: "Login tab label.",
    maxLength: 20,
    allowedVariables: [],
  },
  {
    key: "auth.create_btn",
    defaultValue: "Create My Stamp Card",
    group: "customer_auth",
    label: "Create Card Button",
    helpText: "Registration submit button.",
    maxLength: 32,
    allowedVariables: [],
  },
  // Cashier POS
  {
    key: "cashier.title",
    defaultValue: "Cashier Counter",
    group: "cashier_pos",
    label: "POS Title",
    helpText: "Header on the cashier scanner screen.",
    maxLength: 32,
    allowedVariables: [],
  },
  {
    key: "cashier.scan_btn",
    defaultValue: "Scan Code",
    group: "cashier_pos",
    label: "Scan Button",
    helpText: "Opens camera barcode/QR scanner.",
    maxLength: 24,
    allowedVariables: [],
  },
  {
    key: "cashier.add_stamp_btn",
    defaultValue: "Add Stamp",
    group: "cashier_pos",
    label: "Add Stamp Button",
    helpText: "Primary stamp submission button.",
    maxLength: 24,
    allowedVariables: [],
  },
  {
    key: "cashier.give_reward_btn",
    defaultValue: "Give Reward",
    group: "cashier_pos",
    label: "Give Reward Button",
    helpText: "Confirms reward handout and resets card.",
    maxLength: 24,
    allowedVariables: [],
  },
  {
    key: "cashier.offline_banner",
    defaultValue: "You are offline. Stamping is disabled until connection returns.",
    group: "cashier_pos",
    label: "Offline Warning Banner",
    helpText: "Displayed when the cashier device loses connectivity.",
    maxLength: 100,
    allowedVariables: [],
  },
  // Messages (message_catalog)
  {
    key: "msg.min_bill_rejected",
    defaultValue: "Minimum qualifying bill is {currency}{amount}.",
    group: "messages",
    label: "Below Minimum Bill Message",
    helpText: "Shown to cashier when bill is below configured minimum.",
    maxLength: 140,
    allowedVariables: ["currency", "amount"],
  },
  {
    key: "msg.daily_limit_reached",
    defaultValue: "Already stamped today. Only one qualifying stamp is allowed per day.",
    group: "messages",
    label: "Daily Limit Message",
    helpText: "Shown when customer already received today's stamp.",
    maxLength: 140,
    allowedVariables: [],
  },
  {
    key: "msg.stamp_added",
    defaultValue: "Stamp added! {name} is now {count}/{required}.",
    group: "messages",
    label: "Stamp Added Toast",
    helpText: "Success message after cashier adds a stamp.",
    maxLength: 140,
    allowedVariables: ["name", "count", "required"],
  },
  {
    key: "msg.reward_given",
    defaultValue: "Reward given! Card reset to 0/{required}.",
    group: "messages",
    label: "Reward Given Toast",
    helpText: "Success message after cashier fulfills redemption.",
    maxLength: 140,
    allowedVariables: ["required"],
  },
  // Landing page
  {
    key: "landing.hero_title",
    defaultValue: "Every Visit Brings You Closer to a Free Treat",
    group: "landing",
    label: "Landing Hero Headline",
    helpText: "Main heading on the public landing page.",
    maxLength: 80,
    allowedVariables: [],
  },
  {
    key: "landing.hero_body",
    defaultValue: "<p>Collect stamps on qualifying bills and pick your favourite rewards straight from your phone.</p>",
    group: "landing",
    label: "Landing Hero Body (Rich Text)",
    helpText: "Short intro copy supporting safe formatting.",
    maxLength: 400,
    allowedVariables: [],
    isRichText: true,
  },
];

export const CONTENT_REGISTRY_MAP = new Map(
  CONTENT_REGISTRY.map((entry) => [entry.key, entry])
);

export const DEFAULT_FEATURE_FLAGS: FeatureFlagDef[] = [
  {
    key: "show_transaction_history",
    label: "Customer Stamp History",
    description: "Allow customers to view their past stamp and redemption history.",
    defaultEnabled: true,
  },
  {
    key: "show_menu_button",
    label: "Menu Button",
    description: "Show the cafe menu button on the customer card.",
    defaultEnabled: true,
  },
  {
    key: "show_swiggy_button",
    label: "Swiggy Button",
    description: "Show the Swiggy ordering link on the customer card.",
    defaultEnabled: true,
  },
  {
    key: "show_review_button",
    label: "Google Review Button",
    description: "Show the independent Google Reviews button (never incentivized).",
    defaultEnabled: true,
  },
  {
    key: "show_announcement_banner",
    label: "Announcement Banner",
    description: "Show an optional short announcement above the stamp card.",
    defaultEnabled: true,
  },
];

export const DEFAULT_SITE_SECTIONS = [
  {
    sectionType: "hero",
    title: "Hero Banner",
    sortOrder: 0,
    isVisible: true,
    isLocked: true,
    config: {
      heading: "Collect Stamps, Enjoy Rewards",
      subheading: "No app download required. Scan at your table and track every visit.",
      ctaLabel: "Open My Stamp Card",
      ctaHref: "#join",
    },
  },
  {
    sectionType: "steps",
    title: "How It Works",
    sortOrder: 1,
    isVisible: true,
    isLocked: false,
    config: {
      items: [
        { title: "Scan & Join", body: "Scan the table QR and create your card in seconds." },
        { title: "Earn Stamps", body: "Show your code at billing on qualifying orders." },
        { title: "Pick 3 Rewards", body: "Unlock your choice of 3 rewards at 12 stamps." },
      ],
    },
  },
  {
    sectionType: "faq",
    title: "Quick FAQ",
    sortOrder: 2,
    isVisible: true,
    isLocked: false,
    config: {
      items: [
        { q: "Do I need an app?", a: "No, your digital card opens right in your mobile browser." },
        { q: "Do stamps expire?", a: "Active cards expire 2 months after the first stamp." },
      ],
    },
  },
] as const;

export interface ContentBundle {
  version: number;
  entries: Record<string, string>;
  messages: Record<string, string>;
  flags: Record<string, boolean>;
  sections: Array<{
    id: string;
    sectionType: string;
    title: string;
    sortOrder: number;
    isVisible: boolean;
    isLocked: boolean;
    config: Record<string, unknown>;
  }>;
}

export function buildDefaultContentBundle(): ContentBundle {
  const entries: Record<string, string> = {};
  const messages: Record<string, string> = {};
  for (const item of CONTENT_REGISTRY) {
    if (item.group === "messages") {
      messages[item.key] = item.defaultValue;
    } else {
      entries[item.key] = item.defaultValue;
    }
  }
  const flags: Record<string, boolean> = {};
  for (const f of DEFAULT_FEATURE_FLAGS) {
    flags[f.key] = f.defaultEnabled;
  }
  return {
    version: 0,
    entries,
    messages,
    flags,
    sections: [],
  };
}

/**
 * Resolves a content string from a loaded bundle, interpolating `{variables}`.
 * Always falls back to the registry default — never returns blank or raw keys.
 */
export function t(
  bundle: Pick<ContentBundle, "entries" | "messages"> | null | undefined,
  key: string,
  vars?: Record<string, string | number>
): string {
  const def = CONTENT_REGISTRY_MAP.get(key);
  const template =
    bundle?.entries?.[key] ??
    bundle?.messages?.[key] ??
    def?.defaultValue ??
    "";

  if (!vars) return template;
  return template.replace(/\{([a-zA-Z0-9_]+)\}/g, (match, name: string) =>
    Object.prototype.hasOwnProperty.call(vars, name) ? String(vars[name]) : match
  );
}
