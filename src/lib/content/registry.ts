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
    defaultValue: "Show this code at billing to claim",
    group: "customer_card",
    label: "Redemption Code Caption",
    helpText: "Shown above code when reward choice is pending.",
    maxLength: 48,
    allowedVariables: [],
    isCore: true,
  },
  {
    key: "card.awaiting_cashier",
    defaultValue: "Ready to redeem ({count} items)",
    group: "customer_card",
    label: "Awaiting Cashier Badge",
    helpText: "Status while pending redemption.",
    maxLength: 36,
    allowedVariables: ["count"],
    isCore: true,
  },
  {
    key: "card.choose_rewards_btn",
    defaultValue: "Choose your {count} rewards",
    group: "customer_rewards",
    label: "Choose Rewards Button",
    helpText: "Primary button when card is complete.",
    maxLength: 32,
    allowedVariables: ["count"],
    isCore: true,
  },
  // Customer Expired State
  {
    key: "expired.notice",
    defaultValue: "Your card has expired. Tap below to get a new card.",
    group: "customer_expired",
    label: "Expired Card Notice (Request Mode)",
    helpText: "Shown when new_card_mode is customer_requests.",
    maxLength: 88,
    allowedVariables: [],
    isCore: true,
  },
  {
    key: "expired.notice_auto",
    defaultValue: "Your card has expired. A new card will start automatically on your next visit.",
    group: "customer_expired",
    label: "Expired Card Notice (Automatic Mode)",
    helpText: "Shown when new_card_mode is automatic_on_next_visit.",
    maxLength: 96,
    allowedVariables: [],
    isCore: true,
  },
  {
    key: "expired.new_card_btn",
    defaultValue: "Get New Card",
    group: "customer_expired",
    label: "Get New Card Button",
    helpText: "Starts a fresh card cycle after expiry.",
    maxLength: 20,
    allowedVariables: [],
    isCore: true,
  },
  // Customer Bottom Action Row (5 sheets, maxLength 12 for 360px single-row fit)
  {
    key: "action.rewards",
    defaultValue: "Rewards",
    group: "customer_actions",
    label: "Rewards Button",
    helpText: "Bottom bar label (max 12 chars).",
    maxLength: 12,
    allowedVariables: [],
    isCore: true,
  },
  {
    key: "action.menu",
    defaultValue: "Menu",
    group: "customer_actions",
    label: "Menu Button",
    helpText: "Bottom bar label (max 12 chars).",
    maxLength: 12,
    allowedVariables: [],
  },
  {
    key: "action.swiggy",
    defaultValue: "Swiggy",
    group: "customer_actions",
    label: "Swiggy Button",
    helpText: "Bottom bar label (max 12 chars).",
    maxLength: 12,
    allowedVariables: [],
  },
  {
    key: "action.review",
    defaultValue: "Review",
    group: "customer_actions",
    label: "Review Button",
    helpText: "Bottom bar label (max 12 chars; Google Reviews is independent of rewards).",
    maxLength: 12,
    allowedVariables: [],
  },
  {
    key: "action.terms",
    defaultValue: "Terms",
    group: "customer_actions",
    label: "Terms Button",
    helpText: "Always-visible Terms button label (max 12 chars; cannot be hidden).",
    maxLength: 12,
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
    defaultValue: "Stamp added. {name} is now {count}/{required}.",
    group: "messages",
    label: "Stamp Added Toast",
    helpText: "Success message after cashier adds a stamp.",
    maxLength: 140,
    allowedVariables: ["name", "count", "required"],
  },
  {
    key: "msg.reward_given",
    defaultValue: "Reward given. Card reset to 0/{required}.",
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
  // Additional customer UI, accessibility, loading, empty & error keys
  {
    key: "card.tap_zoom",
    defaultValue: "Tap to zoom",
    group: "customer_card",
    label: "Tap to Zoom Label",
    helpText: "Short hint beside barcode/QR.",
    maxLength: 20,
    allowedVariables: [],
    isCore: true,
  },
  {
    key: "card.refresh_aria",
    defaultValue: "Refresh card",
    group: "customer_card",
    label: "Refresh Button ARIA Label",
    helpText: "Screen reader label for refresh icon.",
    maxLength: 32,
    allowedVariables: [],
  },
  {
    key: "card.menu_aria",
    defaultValue: "Account and history menu",
    group: "customer_card",
    label: "Menu Icon ARIA Label",
    helpText: "Screen reader label for account icon.",
    maxLength: 40,
    allowedVariables: [],
  },
  {
    key: "card.cancel_btn",
    defaultValue: "Cancel",
    group: "customer_card",
    label: "Cancel Pending Button",
    helpText: "Cancels a pending reward choice before pickup.",
    maxLength: 16,
    allowedVariables: [],
  },
  {
    key: "card.deactivated_notice",
    defaultValue: "Your loyalty card is currently deactivated. Please contact the counter team.",
    group: "customer_expired",
    label: "Deactivated Card Notice",
    helpText: "Shown when the customer card status is blocked/deactivated.",
    maxLength: 120,
    allowedVariables: [],
    isCore: true,
  },
  {
    key: "card.redeemed_suffix",
    defaultValue: "· {count} redeemed",
    group: "customer_card",
    label: "Redeemed Count Suffix",
    helpText: "Shown next to greeting when customer has fulfilled rewards.",
    maxLength: 28,
    allowedVariables: ["count"],
  },
  {
    key: "card.rewards_sheet_title",
    defaultValue: "{count} Reward Options (Pick {pick})",
    group: "customer_rewards",
    label: "Rewards Sheet Title",
    helpText: "Title for the rewards catalog sheet.",
    maxLength: 48,
    allowedVariables: ["count", "pick"],
  },
  {
    key: "card.rewards_sheet_intro",
    defaultValue: "When you reach {required} stamps, pick any {pick} distinct items below.",
    group: "customer_rewards",
    label: "Rewards Sheet Intro",
    helpText: "Short explanation inside the rewards sheet.",
    maxLength: 120,
    allowedVariables: ["required", "pick"],
  },
  {
    key: "card.pick_sheet_title",
    defaultValue: "Choose {pick} Rewards ({selected}/{pick})",
    group: "customer_rewards",
    label: "Pick Rewards Sheet Title",
    helpText: "Header showing selection progress.",
    maxLength: 48,
    allowedVariables: ["pick", "selected"],
  },
  {
    key: "card.confirm_selection",
    defaultValue: "Confirm Selection",
    group: "customer_rewards",
    label: "Confirm Selection Button",
    helpText: "Confirms chosen reward items.",
    maxLength: 28,
    allowedVariables: [],
  },
  {
    key: "card.generating_code",
    defaultValue: "Generating code...",
    group: "customer_rewards",
    label: "Generating Code Loading Text",
    helpText: "Shown while creating redemption code.",
    maxLength: 28,
    allowedVariables: [],
  },
  {
    key: "sheet.menu_title",
    defaultValue: "Cafe Menu",
    group: "customer_actions",
    label: "Menu Sheet Title",
    helpText: "Heading inside Menu bottom sheet.",
    maxLength: 32,
    allowedVariables: [],
  },
  {
    key: "sheet.menu_open_btn",
    defaultValue: "Open Full Menu",
    group: "customer_actions",
    label: "Open Menu Button",
    helpText: "External link button for menu PDF or URL.",
    maxLength: 28,
    allowedVariables: [],
  },
  {
    key: "sheet.menu_empty",
    defaultValue: "Menu link has not been configured yet. Ask our counter team for today's specials.",
    group: "customer_actions",
    label: "Menu Empty State",
    helpText: "Shown when no menu URL or items are configured.",
    maxLength: 120,
    allowedVariables: [],
  },
  {
    key: "sheet.swiggy_title",
    defaultValue: "Order on Swiggy",
    group: "customer_actions",
    label: "Swiggy Sheet Title",
    helpText: "Heading inside Swiggy bottom sheet.",
    maxLength: 32,
    allowedVariables: [],
  },
  {
    key: "sheet.swiggy_open_btn",
    defaultValue: "Open Swiggy Store",
    group: "customer_actions",
    label: "Swiggy Link Button",
    helpText: "Button opening Swiggy URL.",
    maxLength: 28,
    allowedVariables: [],
  },
  {
    key: "sheet.swiggy_empty",
    defaultValue: "Swiggy ordering link is not configured yet.",
    group: "customer_actions",
    label: "Swiggy Empty State",
    helpText: "Shown when no Swiggy URL is set.",
    maxLength: 80,
    allowedVariables: [],
  },
  {
    key: "sheet.review_title",
    defaultValue: "Enjoyed your visit?",
    group: "customer_actions",
    label: "Review Sheet Title",
    helpText: "Heading inside Google Reviews sheet.",
    maxLength: 32,
    allowedVariables: [],
  },
  {
    key: "sheet.review_body",
    defaultValue: "Your honest feedback helps our café team grow.",
    group: "customer_actions",
    label: "Review Sheet Body",
    helpText: "Short encouragement copy.",
    maxLength: 100,
    allowedVariables: [],
  },
  {
    key: "sheet.review_btn",
    defaultValue: "Leave a Google Review",
    group: "customer_actions",
    label: "Review Link Button",
    helpText: "Opens Google Reviews URL.",
    maxLength: 32,
    allowedVariables: [],
  },
  {
    key: "sheet.review_disclaimer",
    defaultValue: "Reviews are completely independent from loyalty stamps and rewards. No reward is ever offered for a review.",
    group: "customer_actions",
    label: "Review Independence Disclaimer",
    helpText: "Required by Google Reviews policy.",
    maxLength: 160,
    allowedVariables: [],
    isCore: true,
  },
  {
    key: "sheet.terms_title",
    defaultValue: "Terms & Conditions (v{version})",
    group: "customer_actions",
    label: "Terms Sheet Title",
    helpText: "Heading showing current Terms version.",
    maxLength: 40,
    allowedVariables: ["version"],
  },
  {
    key: "sheet.privacy_link",
    defaultValue: "View Privacy Policy",
    group: "customer_actions",
    label: "Privacy Policy Link",
    helpText: "Link text to privacy page.",
    maxLength: 28,
    allowedVariables: [],
  },
  {
    key: "sheet.tc_reaccept_title",
    defaultValue: "Updated Terms & Conditions",
    group: "customer_actions",
    label: "T&C Re-accept Title",
    helpText: "Modal heading when material Terms change.",
    maxLength: 40,
    allowedVariables: [],
    isCore: true,
  },
  {
    key: "sheet.tc_reaccept_btn",
    defaultValue: "I Accept Updated Terms",
    group: "customer_actions",
    label: "T&C Re-accept Button",
    helpText: "Accept button for material Terms updates.",
    maxLength: 32,
    allowedVariables: [],
    isCore: true,
  },
  {
    key: "sheet.account_title",
    defaultValue: "My Account & History",
    group: "customer_card",
    label: "Account Sheet Title",
    helpText: "Heading for profile/history/PIN sheet.",
    maxLength: 36,
    allowedVariables: [],
  },
  {
    key: "sheet.history_heading",
    defaultValue: "Recent Activity",
    group: "customer_card",
    label: "History Heading",
    helpText: "Subheading above stamp history.",
    maxLength: 28,
    allowedVariables: [],
  },
  {
    key: "sheet.history_empty",
    defaultValue: "No stamp activity yet.",
    group: "customer_card",
    label: "History Empty State",
    helpText: "Shown when customer has no events yet.",
    maxLength: 48,
    allowedVariables: [],
  },
  {
    key: "sheet.change_pin_btn",
    defaultValue: "Change PIN",
    group: "customer_card",
    label: "Change PIN Button",
    helpText: "Saves updated customer PIN.",
    maxLength: 24,
    allowedVariables: [],
  },
  {
    key: "sheet.current_pin_ph",
    defaultValue: "Current PIN",
    group: "customer_card",
    label: "Current PIN Placeholder",
    helpText: "Input placeholder.",
    maxLength: 24,
    allowedVariables: [],
  },
  {
    key: "sheet.new_pin_ph",
    defaultValue: "New PIN",
    group: "customer_card",
    label: "New PIN Placeholder",
    helpText: "Input placeholder.",
    maxLength: 24,
    allowedVariables: [],
  },
  {
    key: "sheet.export_data_btn",
    defaultValue: "Download My Data",
    group: "customer_card",
    label: "Export Data Button",
    helpText: "Downloads customer JSON export.",
    maxLength: 28,
    allowedVariables: [],
  },
  {
    key: "sheet.logout_btn",
    defaultValue: "Log Out",
    group: "customer_card",
    label: "Logout Button",
    helpText: "Signs out the customer session.",
    maxLength: 20,
    allowedVariables: [],
  },
  {
    key: "sheet.delete_btn",
    defaultValue: "Delete Account",
    group: "customer_card",
    label: "Delete Account Button",
    helpText: "Anonymizes and deletes customer account.",
    maxLength: 24,
    allowedVariables: [],
  },
  {
    key: "sheet.close_label",
    defaultValue: "Close",
    group: "customer_actions",
    label: "Close Sheet Label",
    helpText: "Accessible close label for sheets.",
    maxLength: 16,
    allowedVariables: [],
  },
  // Auth placeholders & helper text
  {
    key: "auth.name_label",
    defaultValue: "Your Name",
    group: "customer_auth",
    label: "Name Field Label",
    helpText: "Registration form label.",
    maxLength: 24,
    allowedVariables: [],
  },
  {
    key: "auth.name_ph",
    defaultValue: "Full name",
    group: "customer_auth",
    label: "Name Input Placeholder",
    helpText: "Registration input hint.",
    maxLength: 28,
    allowedVariables: [],
  },
  {
    key: "auth.phone_label",
    defaultValue: "Mobile Number",
    group: "customer_auth",
    label: "Mobile Field Label",
    helpText: "Auth form label.",
    maxLength: 24,
    allowedVariables: [],
  },
  {
    key: "auth.phone_ph",
    defaultValue: "10-digit mobile number",
    group: "customer_auth",
    label: "Mobile Placeholder",
    helpText: "Auth input hint.",
    maxLength: 32,
    allowedVariables: [],
  },
  {
    key: "auth.pin_label",
    defaultValue: "{digits}-Digit PIN",
    group: "customer_auth",
    label: "PIN Field Label",
    helpText: "Auth form label.",
    maxLength: 24,
    allowedVariables: ["digits"],
  },
  {
    key: "auth.pin_ph",
    defaultValue: "{digits} digits",
    group: "customer_auth",
    label: "PIN Placeholder",
    helpText: "Auth input hint.",
    maxLength: 24,
    allowedVariables: ["digits"],
  },
  {
    key: "auth.login_btn",
    defaultValue: "Open My Stamp Card",
    group: "customer_auth",
    label: "Login Submit Button",
    helpText: "Sign-in submit button.",
    maxLength: 32,
    allowedVariables: [],
  },
  {
    key: "auth.submitting",
    defaultValue: "Please wait...",
    group: "customer_auth",
    label: "Auth Submitting Text",
    helpText: "Shown while registering or logging in.",
    maxLength: 24,
    allowedVariables: [],
  },
  {
    key: "auth.welcome_hint",
    defaultValue: "Collect {required} stamps for {pick} rewards.",
    group: "customer_auth",
    label: "Auth Subtitle (No Welcome Stamp)",
    helpText: "Shown above registration form when welcome stamp is OFF.",
    maxLength: 80,
    allowedVariables: ["required", "pick"],
  },
  {
    key: "auth.welcome_hint_bonus",
    defaultValue: "Collect {required} stamps for {pick} rewards. Includes 1 welcome stamp.",
    group: "customer_auth",
    label: "Auth Subtitle (With Welcome Stamp)",
    helpText: "Shown above registration form when welcome stamp is ON.",
    maxLength: 96,
    allowedVariables: ["required", "pick"],
  },
  // Server error code mappings in message_catalog
  {
    key: "msg.err_generic",
    defaultValue: "Something went wrong. Please try again.",
    group: "messages",
    label: "Generic Error Message",
    helpText: "Fallback message when an unexpected error happens.",
    maxLength: 140,
    allowedVariables: [],
  },
  {
    key: "msg.err_network",
    defaultValue: "Network error. Please retry.",
    group: "messages",
    label: "Network Error Message",
    helpText: "Shown when request fails due to connectivity.",
    maxLength: 100,
    allowedVariables: [],
  },
  {
    key: "msg.err_card_expired",
    defaultValue: "Your card has expired. Request a new card to collect stamps.",
    group: "messages",
    label: "Expired Card Error",
    helpText: "Returned when attempting to stamp an expired card.",
    maxLength: 140,
    allowedVariables: [],
  },
  {
    key: "msg.err_bill_required",
    defaultValue: "Bill amount is required.",
    group: "messages",
    label: "Bill Required Error",
    helpText: "Returned when cashier submits stamp without bill amount.",
    maxLength: 100,
    allowedVariables: [],
  },
  {
    key: "msg.err_bill_invalid",
    defaultValue: "Enter a valid positive bill amount with up to 2 decimal places.",
    group: "messages",
    label: "Invalid Bill Amount Error",
    helpText: "Returned on invalid rupee input.",
    maxLength: 120,
    allowedVariables: [],
  },
  {
    key: "msg.err_dup_bill_ref",
    defaultValue: "This bill reference has already been used today.",
    group: "messages",
    label: "Duplicate Bill Reference Error",
    helpText: "Returned when a bill reference is reused the same day.",
    maxLength: 120,
    allowedVariables: [],
  },
  {
    key: "msg.err_pin_updated",
    defaultValue: "PIN updated successfully.",
    group: "messages",
    label: "PIN Updated Message",
    helpText: "Shown after customer changes PIN.",
    maxLength: 80,
    allowedVariables: [],
  },
  {
    key: "msg.err_new_card_failed",
    defaultValue: "Could not create a new card right now.",
    group: "messages",
    label: "New Card Error",
    helpText: "Shown if new-card request fails.",
    maxLength: 100,
    allowedVariables: [],
  },
  {
    key: "msg.err_select_exact",
    defaultValue: "Please select exactly {count} items.",
    group: "messages",
    label: "Reward Count Error",
    helpText: "Shown when selection count doesn't match required pick count.",
    maxLength: 80,
    allowedVariables: ["count"],
  },
  {
    key: "card.pick_selected_counter",
    defaultValue: "{selected} of {pick} selected",
    group: "customer_rewards",
    label: "Selection Counter",
    helpText: "Shown in sticky footer of reward picker.",
    maxLength: 36,
    allowedVariables: ["selected", "pick"],
  },
  {
    key: "card.pending_items_label",
    defaultValue: "Selected rewards",
    group: "customer_rewards",
    label: "Pending Items Label",
    helpText: "Heading above selected reward names while pending.",
    maxLength: 24,
    allowedVariables: [],
  },
];

export const ERROR_CODE_MESSAGE_KEYS: Record<string, string> = {
  MIN_BILL_NOT_MET: "msg.min_bill_rejected",
  DAILY_LIMIT_REACHED: "msg.daily_limit_reached",
  CARD_EXPIRED: "msg.err_card_expired",
  BILL_REQUIRED: "msg.err_bill_required",
  INVALID_BILL_AMOUNT: "msg.err_bill_invalid",
  BILL_ABOVE_MAX: "msg.err_bill_invalid",
  DUPLICATE_BILL_REFERENCE: "msg.err_dup_bill_ref",
  CUSTOMER_BLOCKED: "card.deactivated_notice",
  STAFF_BLOCKLIST: "msg.err_generic",
  COOLDOWN_ACTIVE: "msg.daily_limit_reached",
  CARD_COMPLETE: "card.reward_unlocked",
  CASHIER_UNDO_DISABLED: "msg.err_generic",
  VOID_WINDOW_EXPIRED: "msg.err_generic",
  REASON_REQUIRED: "msg.err_generic",
  ACTIVE_CARD_EXISTS: "msg.err_new_card_failed",
  CONFIG_MISSING: "msg.err_generic",
  NOT_FOUND: "msg.err_generic",
  CUSTOMER_NOT_FOUND: "msg.err_generic",
  PHONE_EXISTS: "msg.err_generic",
};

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
