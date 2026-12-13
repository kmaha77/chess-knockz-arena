import { Capacitor } from '@capacitor/core';
import {
  AdMob,
  AdmobConsentStatus,
  BannerAdSize,
  BannerAdPosition,
  BannerAdPluginEvents,
  InterstitialAdPluginEvents,
  RewardAdPluginEvents,
} from '@capacitor-community/admob';

// Test ads are enabled only when explicitly requested at Vite build time:
// PowerShell: $env:VITE_ADMOB_TEST_MODE = 'true'
const IS_TESTING = import.meta.env?.VITE_ADMOB_TEST_MODE === 'true';
const BANNER_AD_ID = IS_TESTING
  ? 'ca-app-pub-3940256099942544/9214589741'
  : 'ca-app-pub-2226086560846857/7887933455';
const INTERSTITIAL_AD_ID = IS_TESTING
  ? 'ca-app-pub-3940256099942544/1033173712'
  : 'ca-app-pub-2226086560846857/4732634576';
const LIVE_REWARDED_AD_ID = 'ca-app-pub-2226086560846857/1585881429';
const REWARDED_AD_ID = IS_TESTING
  ? 'ca-app-pub-3940256099942544/5224354917'
  : LIVE_REWARDED_AD_ID;

const BANNER_BOTTOM_MARGIN = 0;
const BANNER_TOP_MARGIN = 8;

let initialized = false;
let initializationPromise = null;
let canRequestAds = false;
let privacyOptionsRequired = false;

let bannerListenersAttached = false;
let bannerRequestInFlight = false;
let bannerLoaded = false;
let bannerPosition = BannerAdPosition.BOTTOM_CENTER;
let bannerRequestedPosition = null;
let bannerRenderedPosition = null;
let bannerPositionUpdateInFlight = false;
let bannerHeight = 0;
let bannerRetryTimer = null;

let interstitialReady = false;
let interstitialLoading = false;
let interstitialShowing = false;
let interstitialListenersAttached = false;

let rewardedReady = false;
let rewardedLoading = false;
let rewardedShowing = false;
let rewardedAwaitingDismissal = false;
let rewardedDismissed = false;
let rewardedListenersAttached = false;
let rewardedLoadPromise = null;

function bannerOptions(position) {
  return {
    adId: BANNER_AD_ID,
    adSize: BannerAdSize.ADAPTIVE_BANNER,
    position,
    margin: position === BannerAdPosition.TOP_CENTER
      ? BANNER_TOP_MARGIN
      : BANNER_BOTTOM_MARGIN,
    isTesting: IS_TESTING,
  };
}

function updateBannerLayoutInset() {
  const keyboardOpen = document.documentElement.classList.contains('ck-keyboard-open');
  const reserveBottom = bannerLoaded &&
    bannerHeight > 0 &&
    bannerPosition === BannerAdPosition.BOTTOM_CENTER &&
    !keyboardOpen;
  document.documentElement.style.setProperty(
    '--admob-banner-height',
    reserveBottom ? `${bannerHeight}px` : '0px'
  );
}

function scheduleBannerRetry() {
  if (bannerRetryTimer || !canRequestAds || !Capacitor.isNativePlatform()) return;
  bannerRetryTimer = window.setTimeout(() => {
    bannerRetryTimer = null;
    if (bannerLoaded || bannerRequestInFlight) return;
    requestBanner();
  }, 30000);
}

async function applyExistingBannerPosition() {
  if (!bannerLoaded || bannerPositionUpdateInFlight) return;
  if (bannerRenderedPosition === bannerPosition) {
    updateBannerLayoutInset();
    return;
  }

  bannerPositionUpdateInFlight = true;
  const targetPosition = bannerPosition;
  try {
    // AdMob plugin 8.4+ updates the existing Android banner in place when
    // the same ad unit and adaptive size are passed with a new position/margin.
    await AdMob.showBanner(bannerOptions(targetPosition));
    bannerRenderedPosition = targetPosition;
  } catch (error) {
    console.error('[AdMob] In-place banner position update failed:', error);
  } finally {
    bannerPositionUpdateInFlight = false;
    updateBannerLayoutInset();
    if (bannerLoaded && bannerRenderedPosition !== bannerPosition) {
      applyExistingBannerPosition();
    }
  }
}

async function attachBannerListeners() {
  if (bannerListenersAttached) return;
  bannerListenersAttached = true;

  await AdMob.addListener(BannerAdPluginEvents.Loaded, () => {
    bannerLoaded = true;
    bannerRequestInFlight = false;
    if (bannerRetryTimer) {
      clearTimeout(bannerRetryTimer);
      bannerRetryTimer = null;
    }

    // Record the position used by the pending initial request. If the user
    // focused a textbox while it was loading, move that same banner afterwards.
    if (bannerRequestedPosition !== null) {
      bannerRenderedPosition = bannerRequestedPosition;
      bannerRequestedPosition = null;
    }
    updateBannerLayoutInset();
    console.info('[AdMob] BANNER LOADED', BANNER_AD_ID);

    if (bannerRenderedPosition !== bannerPosition) {
      applyExistingBannerPosition();
    }
  });

  await AdMob.addListener(BannerAdPluginEvents.SizeChanged, (size) => {
    bannerHeight = Math.max(0, Number(size?.height) || 0);
    updateBannerLayoutInset();
    console.info('[AdMob] BANNER SIZE CHANGED', JSON.stringify(size));
  });

  await AdMob.addListener(BannerAdPluginEvents.FailedToLoad, (error) => {
    bannerLoaded = false;
    bannerRequestInFlight = false;
    bannerRequestedPosition = null;
    bannerRenderedPosition = null;
    bannerHeight = 0;
    updateBannerLayoutInset();
    console.error('[AdMob] BANNER FAILED TO LOAD', JSON.stringify(error));
    // Never hide/remove on a normal refresh failure; one recovery request only.
    scheduleBannerRetry();
  });
}

async function attachInterstitialListeners() {
  if (interstitialListenersAttached) return;
  interstitialListenersAttached = true;

  await AdMob.addListener(InterstitialAdPluginEvents.Loaded, () => {
    interstitialReady = true;
    interstitialLoading = false;
  });
  await AdMob.addListener(InterstitialAdPluginEvents.Dismissed, () => {
    interstitialReady = false;
    interstitialShowing = false;
    preloadInterstitial();
  });
  await AdMob.addListener(InterstitialAdPluginEvents.FailedToLoad, (error) => {
    interstitialReady = false;
    interstitialLoading = false;
    console.warn('[AdMob] INTERSTITIAL FAILED TO LOAD', error);
  });
  await AdMob.addListener(InterstitialAdPluginEvents.FailedToShow, (error) => {
    interstitialReady = false;
    interstitialShowing = false;
    console.warn('[AdMob] INTERSTITIAL FAILED TO SHOW', error);
    preloadInterstitial();
  });
}

function maybeReloadRewardedAfterClose() {
  if (!rewardedDismissed || rewardedShowing) return;
  rewardedDismissed = false;
  rewardedAwaitingDismissal = false;
  // Give the native full-screen presentation a brief moment to finish closing.
  window.setTimeout(() => { void preloadRewarded(); }, 300);
}

async function attachRewardedListeners() {
  if (rewardedListenersAttached) return;
  rewardedListenersAttached = true;

  await AdMob.addListener(RewardAdPluginEvents.Loaded, (info) => {
    rewardedReady = true;
    rewardedLoading = false;
    console.info('[AdMob] REWARDED VIDEO LOADED', info?.adUnitId || REWARDED_AD_ID);
  });
  await AdMob.addListener(RewardAdPluginEvents.FailedToLoad, (error) => {
    rewardedReady = false;
    rewardedLoading = false;
    console.warn('[AdMob] REWARDED VIDEO FAILED TO LOAD', error);
  });
  await AdMob.addListener(RewardAdPluginEvents.Rewarded, (reward) => {
    // Diagnostic only. showRewardedAd() uses its returned promise as the sole
    // grant authority, preventing the event and promise from granting twice.
    console.info('[AdMob] REWARDED EVENT RECEIVED', reward?.amount, reward?.type);
  });
  await AdMob.addListener(RewardAdPluginEvents.Dismissed, () => {
    rewardedReady = false;
    rewardedDismissed = true;
    console.info('[AdMob] REWARDED VIDEO DISMISSED');
    maybeReloadRewardedAfterClose();
  });
  await AdMob.addListener(RewardAdPluginEvents.FailedToShow, (error) => {
    rewardedReady = false;
    rewardedAwaitingDismissal = false;
    rewardedDismissed = true;
    console.warn('[AdMob] REWARDED VIDEO FAILED TO SHOW', error);
    maybeReloadRewardedAfterClose();
  });
}

export async function initAdMob() {
  if (!Capacitor.isNativePlatform()) return false;
  if (initialized) return canRequestAds;
  if (initializationPromise) return initializationPromise;

  initializationPromise = (async () => {
    // Do not cache a failed UMP request as a permanent app-session failure.
    // A later banner/page attempt may retry consent initialization. Ads remain
    // blocked unless UMP explicitly reports canRequestAds === true.
    try {
      let consent = await AdMob.requestConsentInfo();
      if (
        consent.isConsentFormAvailable &&
        consent.status === AdmobConsentStatus.REQUIRED
      ) {
        consent = await AdMob.showConsentForm();
      }

      canRequestAds = consent?.canRequestAds === true;
      privacyOptionsRequired =
        consent?.privacyOptionsRequirementStatus === 'REQUIRED';

      console.info('[AdMob] CONSENT RESULT', JSON.stringify({
        status: consent?.status,
        canRequestAds,
        privacyOptionsRequired,
        consentFormAvailable: consent?.isConsentFormAvailable,
      }));

      if (!canRequestAds) {
        console.warn('[AdMob] Ads are not requested: UMP consent does not allow ads yet.');
        return false;
      }

      await AdMob.initialize({ initializeForTesting: IS_TESTING });
      await attachBannerListeners();
      await attachInterstitialListeners();
      await attachRewardedListeners();
      initialized = true;
      console.info(`[AdMob] ${IS_TESTING ? 'GOOGLE TEST ADS' : 'PRODUCTION AD UNITS'} MODE`);
      void preloadInterstitial();
      void preloadRewarded();
      return true;
    } catch (error) {
      canRequestAds = false;
      privacyOptionsRequired = false;
      initialized = false;
      console.error('[AdMob] UMP/AdMob initialization blocked. Configure the relevant published privacy message for this App ID in AdMob Console:', error);
      return false;
    } finally {
      initializationPromise = null;
    }
  })();

  return initializationPromise;
}

async function requestBanner() {
  if (!Capacitor.isNativePlatform() || !initialized || !canRequestAds ||
      bannerLoaded || bannerRequestInFlight || bannerRetryTimer) return false;

  bannerRequestInFlight = true;
  bannerRequestedPosition = bannerPosition;
  try {
    await AdMob.showBanner(bannerOptions(bannerRequestedPosition));
    console.info('[AdMob] BANNER REQUEST ACCEPTED', bannerRequestedPosition);
    // A resolved Promise means the native request was accepted, not that an ad
    // was filled. Loaded / FailedToLoad events are the source of truth.
    return true;
  } catch (error) {
    bannerRequestInFlight = false;
    bannerRequestedPosition = null;
    console.error('[AdMob] BANNER REQUEST ERROR', error);
    scheduleBannerRetry();
    return false;
  }
}

export async function showBanner() {
  const ready = await initAdMob();
  if (!ready) return false;
  if (bannerLoaded) return applyExistingBannerPosition();
  return requestBanner();
}

async function setBannerPosition(position) {
  if (!Capacitor.isNativePlatform()) return false;
  const ready = await initAdMob();
  if (!ready) return false;

  bannerPosition = position;
  updateBannerLayoutInset();

  if (bannerLoaded) return applyExistingBannerPosition();
  // One banner request is already pending: remember the new target. Loaded
  // event applies this target to the same native banner after the initial load.
  if (bannerRequestInFlight || bannerRetryTimer) return true;
  return requestBanner();
}

export async function moveBannerToTop() {
  return setBannerPosition(BannerAdPosition.TOP_CENTER);
}

export async function restoreBannerToBottom() {
  return setBannerPosition(BannerAdPosition.BOTTOM_CENTER);
}

export function hasAdPrivacyOptions() {
  return Capacitor.isNativePlatform() && privacyOptionsRequired;
}

export async function openAdPrivacyOptions() {
  if (!Capacitor.isNativePlatform() || !privacyOptionsRequired || !initialized) return false;

  await AdMob.showPrivacyOptionsForm();
  // UMP must be queried again after the user changes their privacy choices.
  const consent = await AdMob.requestConsentInfo();
  canRequestAds = consent?.canRequestAds === true;
  privacyOptionsRequired =
    consent?.privacyOptionsRequirementStatus === 'REQUIRED';

  if (!canRequestAds) {
    bannerLoaded = false;
    bannerHeight = 0;
    bannerRenderedPosition = null;
    updateBannerLayoutInset();
    try { await AdMob.hideBanner(); } catch (error) {
      console.warn('[AdMob] Could not hide banner after consent was withdrawn:', error);
    }
    interstitialReady = false;
    return false;
  }

  if (!bannerLoaded) await requestBanner();
  void preloadInterstitial();
  void preloadRewarded();
  return true;
}

export async function preloadInterstitial() {
  if (!Capacitor.isNativePlatform() || !initialized || !canRequestAds ||
      interstitialReady || interstitialLoading) return;

  interstitialLoading = true;
  try {
    await AdMob.prepareInterstitial({
      adId: INTERSTITIAL_AD_ID,
      isTesting: IS_TESTING,
    });
    interstitialReady = true;
  } catch (error) {
    interstitialReady = false;
    console.warn('[AdMob] INTERSTITIAL PRELOAD FAILED', error);
  } finally {
    interstitialLoading = false;
  }
}

export async function showInterstitial() {
  if (!Capacitor.isNativePlatform() || !initialized || !canRequestAds || interstitialShowing) return false;
  if (!interstitialReady) {
    preloadInterstitial();
    return false;
  }

  interstitialShowing = true;
  try {
    await AdMob.showInterstitial();
    interstitialReady = false;
    return true;
  } catch (error) {
    interstitialReady = false;
    console.warn('[AdMob] INTERSTITIAL SHOW FAILED', error);
    return false;
  } finally {
    interstitialShowing = false;
    preloadInterstitial();
  }
}

export async function preloadRewarded() {
  if (!Capacitor.isNativePlatform() || !initialized || !canRequestAds || !REWARDED_AD_ID ||
      rewardedReady || rewardedLoading || rewardedShowing || rewardedAwaitingDismissal) return false;
  if (rewardedLoadPromise) return rewardedLoadPromise;

  rewardedLoading = true;
  rewardedLoadPromise = (async () => {
    try {
      await AdMob.prepareRewardVideoAd({
        adId: REWARDED_AD_ID,
        isTesting: IS_TESTING,
        immersiveMode: true,
      });
      rewardedReady = true;
      console.info('[AdMob] REWARDED VIDEO PREPARED', REWARDED_AD_ID);
      return true;
    } catch (error) {
      rewardedReady = false;
      console.warn('[AdMob] REWARDED VIDEO PRELOAD FAILED', error);
      return false;
    } finally {
      rewardedLoading = false;
      rewardedLoadPromise = null;
    }
  })();
  return rewardedLoadPromise;
}

export async function showRewardedAd() {
  if (!Capacitor.isNativePlatform()) {
    return { ok: false, reason: 'Rewarded videos are available in the Android app.' };
  }
  if (!REWARDED_AD_ID) {
    return { ok: false, reason: 'The live rewarded-ad unit is not configured in this app build.' };
  }
  const ready = await initAdMob();
  if (!ready || !canRequestAds) {
    return { ok: false, reason: 'Ads are not ready. Check AdMob privacy consent and app setup, then try again.' };
  }
  if (rewardedShowing) {
    return { ok: false, reason: 'A rewarded video is already opening.' };
  }

  if (!rewardedReady) {
    const prepared = await preloadRewarded();
    if (!prepared || !rewardedReady) {
      return { ok: false, reason: rewardedAwaitingDismissal
        ? 'The previous video is still closing. Try again in a moment.'
        : 'Rewarded video is not ready yet. Please try again shortly.' };
    }
  }

  rewardedShowing = true;
  rewardedReady = false;
  rewardedAwaitingDismissal = true;
  rewardedDismissed = false;
  try {
    // The plugin promise resolves only when the SDK awards the reward.
    // Dismissed alone is never treated as a completed reward.
    const reward = await AdMob.showRewardVideoAd({ adId: REWARDED_AD_ID });
    if (!reward) {
      return { ok: false, reason: 'The video ended without a reward confirmation. Please try again.' };
    }
    console.info('[AdMob] REWARDED VIDEO EARNED', reward.amount, reward.type);
    return { ok: true, reward };
  } catch (error) {
    rewardedReady = false;
    if (error?.code === 'REWARDED_AD_CANCELLED') {
      rewardedAwaitingDismissal = false;
      rewardedDismissed = true;
      return { ok: false, reason: 'The video was closed before the reward. Watch it to completion to unlock this hint.' };
    }
    rewardedAwaitingDismissal = false;
    rewardedDismissed = true;
    console.warn('[AdMob] REWARDED VIDEO SHOW FAILED', error);
    return { ok: false, reason: 'The rewarded video could not be shown. Please try again.' };
  } finally {
    rewardedShowing = false;
    maybeReloadRewardedAfterClose();
  }
}
