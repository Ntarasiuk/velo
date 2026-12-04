/**
 * Finds and removes tracking pixels from email HTML: images whose only job
 * is to tell the sender the mail was opened. Runs on every message, also
 * when remote images are shown.
 */

const KNOWN_TRACKERS: [RegExp, string][] = [
  [/list-manage\.com\/track\/open|mailchimp\.com\/.*open/i, "Mailchimp"],
  [/mandrillapp\.com\/track/i, "Mandrill"],
  [/sendgrid\.(net|com)\/(wf\/open|ls\/|ss\/o)/i, "SendGrid"],
  [/(t\.hubspotemail\.net|track\.hubspot\.com|hubspotstarter\.net|hs-sales-engage\.com|\/e\d?t\/[oc]\/)/i, "HubSpot"],
  [/mailgun\.(org|net)\/o\//i, "Mailgun"],
  [/(trk\.klaviyomail\.com|klaviyo\.com\/.*open)/i, "Klaviyo"],
  [/substack\.com\/o\//i, "Substack"],
  [/google-analytics\.com\/(collect|g\/collect)/i, "Google Analytics"],
  [/returnpath\.net/i, "Return Path"],
  [/(mailtrack\.io|mltrk\.io)/i, "Mailtrack"],
  [/r\.superhuman\.com/i, "Superhuman"],
  [/t\.yesware\.com/i, "Yesware"],
  [/mailfoogae\.appspot\.com/i, "Streak"],
  [/tracking\.cirrusinsight\.com/i, "Cirrus Insight"],
  [/bl-1\.com/i, "Bananatag"],
  [/(via\.intercom\.io|intercom-mail\.com)\/.*\/o/i, "Intercom"],
  [/customeriomail\.com|\/e\/o\//i, "Customer.io"],
  [/rs6\.net\/on\.jsp/i, "Constant Contact"],
  [/(cmail\d*\.com|createsend\d*\.com)\/t\//i, "Campaign Monitor"],
  [/awstrack\.me/i, "Amazon SES"],
  [/spgo\.io/i, "SparkPost"],
  [/beehiiv\.com\/.*open/i, "beehiiv"],
  [/open\.convertkit-mail\d*\.com/i, "ConvertKit"],
  [/\/lt\.php/i, "ActiveCampaign"],
  [/pstmrk\.it\/open/i, "Postmark"],
  [/track\.mixmax\.com/i, "Mixmax"],
  [/(exct\.net|exacttarget\.com)\/open\.aspx/i, "Salesforce"],
  [/linkedin\.com\/emimp/i, "LinkedIn"],
  [/facebook\.com\/email_open_log_pic/i, "Facebook"],
  [/twitter\.com\/scribe\/ibis/i, "X"],
  [/sailthru\.com\/.*beacon|\/img\/[0-9a-f]+\/[0-9a-f]+\.gif$/i, "Sailthru"],
  [/braze\.com\/.*open|ablink\./i, "Braze"],
  [/mjt\.lu\/oo\//i, "Mailjet"],
  [/sendinblue\.com\/.*\/op|sibautomation/i, "Brevo"],
];

const SPACER = /\/(spacer|transparent|blank|clear|empty|shim)[\w-]*\.(gif|png)$/i;

const attr = (tag: string, name: string): string | null => {
  const m = tag.match(new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, "i"));
  return m ? (m[1] ?? m[2] ?? m[3] ?? "") : null;
};

const isTiny = (value: string | null) => value !== null && /^\s*[01](px)?\s*$/i.test(value);

function isHiddenPixel(tag: string): boolean {
  const width = attr(tag, "width");
  const height = attr(tag, "height");
  if (isTiny(width) && isTiny(height)) return true;
  const style = attr(tag, "style") ?? "";
  if (/display\s*:\s*none|visibility\s*:\s*hidden/i.test(style)) return true;
  const tinyStyle = (prop: string) => new RegExp(`(^|;|\\s)(max-)?${prop}\\s*:\\s*[01](px)?\\s*(!important)?\\s*(;|$)`, "i").test(style);
  return (tinyStyle("width") || isTiny(width)) && (tinyStyle("height") || isTiny(height));
}

function hostOf(url: string): string | null {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return null;
  }
}

export interface TrackerResult {
  html: string;
  /** Who was tracking, deduplicated: a service name or the pixel's host. */
  trackers: string[];
}

/** Remove tracking pixels from sanitized email HTML and report who set them. */
export function stripTrackers(html: string): TrackerResult {
  const found = new Set<string>();
  const cleaned = html.replace(/<img\b[^>]*>/gi, (tag) => {
    const src = attr(tag, "src") ?? attr(tag, "data-blocked-src") ?? "";
    if (!/^https?:\/\//i.test(src)) return tag;
    const known = KNOWN_TRACKERS.find(([pattern]) => pattern.test(src));
    if (known) {
      found.add(known[1]);
      return "";
    }
    // Layout spacers are tiny too, but carry no per-recipient address.
    if (SPACER.test(src)) return tag;
    if (isHiddenPixel(tag)) {
      found.add(hostOf(src) ?? "unknown sender");
      return "";
    }
    return tag;
  });
  return { html: cleaned, trackers: [...found] };
}
