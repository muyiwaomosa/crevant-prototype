import { useEffect } from 'react'
import { useLocation } from 'react-router-dom'
import { Hero } from './landing/sections/Hero'
import { Why } from './landing/sections/Why'
import { Who } from './landing/sections/Who'
import { Where } from './landing/sections/Where'
import { UseCases } from './landing/sections/UseCases'
import { How } from './landing/sections/How'
import { OneAccount } from './landing/sections/OneAccount'
import { Invitation } from './landing/sections/Invitation'
import { MobileWaitlistBar } from './landing/sections/MobileWaitlistBar'
import { Seam } from './landing/ui/Story'

// The Splitpost homepage (final website brief, founder-approved Nov 29),
// following the influence framework Hook, Why, Who, Where, How, Invitation:
//
//  HOOK         Don't just post. Get your split.
//  WHY          You do the work. Who gets the reward? (BR-001, locked)
//  WHO          Your value shouldn't be determined by an algorithm. (one audience)
//  WHERE        Imagine what you could build if social media worked for you.
//  USE CASES    Whatever your passion, there's value in sharing it. (BR-004)
//  HOW          A better experience. By design. (the app, principle by principle)
//  ONE ACCOUNT  You don't have to choose a side.
//  INVITATION   The future of social media should benefit all of us. (with the pilot disclosures)
//
// Every call to action goes to the same place (JOIN_PATH): one account and
// one sign up for everyone. Every word comes from landing/copy.ts and
// landing/claims.ts. Rules (enforced by src/public/public-site.test.tsx): no
// promise of money, earnings or reach; Connection Points are never money;
// every amount is labelled simulated; app screens are labelled as sample
// data; no statistics; the waitlist never secures a place.

export function LandingPage() {
  // Links such as /#building: scroll to the section once rendered, and again
  // on every click, even when the address already ends in that #section
  // (each click is a new navigation with its own key, though the hash is the
  // same). Without the key, a second "Discover Splitpost" did nothing.
  const { hash, key } = useLocation()
  useEffect(() => {
    if (!hash) return
    const el = document.getElementById(decodeURIComponent(hash.slice(1)))
    if (el) el.scrollIntoView()
  }, [hash, key])

  return (
    <>
      <Hero />
      <Seam />
      <Why />
      <Seam />
      <Who />
      <Seam />
      <Where />
      <Seam />
      <UseCases />
      <Seam />
      <How />
      <Seam />
      <OneAccount />
      <Seam />
      <Invitation />
      <MobileWaitlistBar />
    </>
  )
}
