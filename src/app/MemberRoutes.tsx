import { Route, Routes } from 'react-router-dom'
import { MemberArea } from './MemberArea'
import { AppNotFound, CliquePage, ComposePage, DiscoverPage, FeedPage, MemberPage, PostPage, ProfilePage, SavedPage } from './pages'
import { MySplitPage, RewardsReviewPage } from './split'
import { PilotSplitPage } from './pilotSplit'
import { ChampionsPage } from './champions'
import { NoticesPage } from './governance'
import { ActivityPage, MessagesPage } from './activity'
import { AdsManagePage } from './ads'
import { ControlCenterPage, InsightsPage } from './insights'
import { GuideReplays, HelpPage } from './guide'
import { AdvertisePage, PrivacyPage as MemberPrivacyPage } from './account'
import { ModerationQueuePage, ModerationAppealsPage, ModerationReportPage } from './moderation'
import { FeedbackEntryPage, FeedbackInboxPage, FeedbackPage } from './feedback'
import { MyFeedbackPage } from './quickFeedback'
import { VideoTestPage } from './video'
import { PrivacySettingsPage, SettingsPage, WelcomePage } from './pages'
import { PostInsightsPage } from './postInsights'
import { TakesPage } from './takes'
import { DiscoverSettingsPage } from './discoverSettings'
import { MyInterestsRoute } from './myInterests'
import { GuidePage } from './guideV2'
import { DiscoverSearchPage, DiscoverSeeAllPage, TopicPage, Ux13DiscoverRoute } from './discover13'
import { WhatYouSharePage } from './makeYours'
import { BoostPage } from './boost'
import { FollowListPage } from './followLists'
import { AboutSampleCreatorsPage } from './sampleCreators'
import { TopReactionsPage } from './v8/topReactions'
import { CatchUpRoute } from './v8/catchUpV8'
import { PushSettingsPage } from './v8/pushV8'
import { AdTestPage } from './adTestResults'
import { AdCampaignsPage } from './adCampaigns'
import { MonetizationLabPage } from './monetizationLab'
import type { AppApi } from './api'
import { AccountPage } from '../public/auth/AccountPage'

/**
 * Every page of the members area under /app. Loaded on demand by
 * src/public/PublicApp.tsx, so visitors to the landing page, sign in and
 * public previews never download it. `api` replaces the data layer, for
 * tests and the screenshot harnesses only.
 */
export default function MemberRoutes({ api }: { api?: AppApi } = {}) {
  return (
    <Routes>
      <Route element={<MemberArea api={api} />}>
          <Route index element={<FeedPage />} />
          <Route path="discover" element={<DiscoverPage />} />
          {/* SP-UX-002 v1.3 S4 (ux13_discover): See All, the one search and the topic pages; "not found" while off. */}
          <Route path="discover/topics" element={<Ux13DiscoverRoute fallback={<AppNotFound />}><DiscoverSeeAllPage what="topics" /></Ux13DiscoverRoute>} />
          <Route path="discover/popular" element={<Ux13DiscoverRoute fallback={<AppNotFound />}><DiscoverSeeAllPage what="popular" /></Ux13DiscoverRoute>} />
          <Route path="discover/creators" element={<Ux13DiscoverRoute fallback={<AppNotFound />}><DiscoverSeeAllPage what="creators" /></Ux13DiscoverRoute>} />
          <Route path="discover/search" element={<Ux13DiscoverRoute fallback={<AppNotFound />}><DiscoverSearchPage /></Ux13DiscoverRoute>} />
          <Route path="topics/:interest" element={<Ux13DiscoverRoute fallback={<AppNotFound />}><TopicPage /></Ux13DiscoverRoute>} />
          <Route path="topics/:interest/:topic" element={<Ux13DiscoverRoute fallback={<AppNotFound />}><TopicPage /></Ux13DiscoverRoute>} />
          <Route path="new" element={<ComposePage />} />
          <Route path="post/:id" element={<PostPage />} />
          <Route path="post/:id/insights" element={<PostInsightsPage />} />
          {/* SP-PRODUCT-003 Package C: the takes on a post (an empty list before the migration). */}
          <Route path="post/:id/takes" element={<TakesPage />} />
          {/* v8 redesign (design_v3): Top reactions (Home's See all); not found while design_v3 is off. */}
          <Route path="top-reactions" element={<TopReactionsPage fallback={<AppNotFound />} />} />
          <Route path="u/:username" element={<MemberPage />} />
          {/* UX-44: Followers / Following (your own always; others' only while follow_lists_public is on). */}
          <Route path="u/:username/:list" element={<FollowListPage />} />
          <Route path="clique" element={<CliquePage />} />
          <Route path="saved" element={<SavedPage />} />
          <Route path="split" element={<MySplitPage />} />
          <Route path="split/review" element={<RewardsReviewPage />} />
          <Route path="split/pilot" element={<PilotSplitPage fallback={<AppNotFound />} />} />
          {/* SP-UX-002 v1.3 S7: Community Champions, only while community_champions is on (not found otherwise). */}
          <Route path="split/champions" element={<ChampionsPage />} />
          {/* v8.1 (design_v3): a Clique member's new posts in the v8 look; off, today's catch-up page. */}
          <Route path="catch-up/:username" element={<CatchUpRoute />} />
          <Route path="profile" element={<ProfilePage />} />
          <Route path="insights" element={<InsightsPage />} />
          <Route path="help" element={<HelpPage />} />
          {/* SP-PRODUCT-005E (guide_v2): the Splitpost guide; off, not found as before. */}
          <Route path="guide" element={<GuidePage fallback={<AppNotFound />} />} />
          {/* SP-ACT-001 R2.5: static, so it renders on every database. */}
          <Route path="about/sample-creators" element={<AboutSampleCreatorsPage />} />
          <Route path="moderation" element={<ModerationQueuePage />} />
          <Route path="moderation/appeals" element={<ModerationAppealsPage />} />
          <Route path="moderation/:id" element={<ModerationReportPage />} />
          <Route path="notices" element={<NoticesPage />} />
          {/* SP-PRODUCT-003 v3.1 Package E: the Activity Centre (not found while activity_centre is off). */}
          <Route path="activity" element={<ActivityPage fallback={<AppNotFound />} />} />
          {/* SP-PRODUCT-005F, SP-PRODUCT-006A: the old Conversations page opens Activity with its Conversations filter (not found unless activity_feed and conversations are on). */}
          <Route path="messages" element={<MessagesPage fallback={<AppNotFound />} />} />
          <Route path="ads" element={<AdsManagePage />} />
          <Route path="control" element={<ControlCenterPage />} />
          {/* Test ads in the feed: the founder's results. */}
          <Route path="control/ad-test" element={<AdTestPage />} />
          <Route path="control/ad-campaigns" element={<AdCampaignsPage />} />
          <Route path="control/monetization-lab" element={<MonetizationLabPage />} />
          <Route path="advertise" element={<AdvertisePage />} />
          <Route path="privacy" element={<MemberPrivacyPage />} />
          <Route path="settings" element={<SettingsPage />} />
          <Route path="settings/privacy" element={<PrivacySettingsPage />} />
          <Route path="settings/discover" element={<DiscoverSettingsPage />} />
          {/* Phone notifications: only while this member can have them (not found otherwise). */}
          <Route path="settings/notifications" element={<PushSettingsPage fallback={<AppNotFound />} />} />
          <Route path="interests" element={<MyInterestsRoute />} />
          {/* SP-MVP-EXT-001 (08 revision 3, screen 13a): only linked while creator_profiles and the preference switches are on. */}
          <Route path="settings/sharing" element={<WhatYouSharePage />} />
          {/* A stub for now: the Boost package builds this page. */}
          <Route path="boost" element={<BoostPage />} />
          {/* SP-UX-001 UX-16: your account, inside the members area's shell. */}
          <Route path="account" element={<AccountPage inShell extra={<GuideReplays />} />} />
          <Route path="video-test" element={<VideoTestPage />} />
          <Route path="welcome" element={<WelcomePage />} />
          <Route path="feedback" element={<FeedbackPage />} />
          <Route path="feedback/mine" element={<MyFeedbackPage />} />
          <Route path="feedback/inbox" element={<FeedbackInboxPage />} />
          <Route path="feedback/inbox/:id" element={<FeedbackEntryPage />} />
          <Route path="*" element={<AppNotFound />} />
      </Route>
    </Routes>
  )
}
