import posthog from "posthog-js";
import { supabase } from "@/integrations/supabase/client";

const KEY = import.meta.env.VITE_POSTHOG_KEY as string | undefined;
const HOST = (import.meta.env.VITE_POSTHOG_HOST as string | undefined) || "https://us.i.posthog.com";

export type AnalyticsEvent =
  | "signup_completed"
  | "location_saved"
  | "recommendation_requested"
  | "recommendation_shown"
  | "recommendation_failed"
  | "crop_saved";

/** Does nothing when no PostHog key is set, so local development works without one. */
export function initAnalytics() {
  if (!KEY) return;
  posthog.init(KEY, {
    api_host: HOST,
    // Only the events listed above are sent: no click capture, recordings or page URLs
    // (sign-in redirect URLs can carry session tokens).
    autocapture: false,
    capture_pageview: false,
    capture_pageleave: false,
    disable_session_recording: true,
  });

  // People are identified by their internal user id only, never by name or email.
  supabase.auth.onAuthStateChange((event, session) => {
    if (session) posthog.identify(session.user.id);
    else if (event === "SIGNED_OUT") posthog.reset();
  });
}

export function track(event: AnalyticsEvent, properties?: Record<string, string | number | boolean>) {
  if (KEY) posthog.capture(event, properties);
}
