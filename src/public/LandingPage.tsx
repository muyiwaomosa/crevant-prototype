import { useEffect } from 'react'
import { useLocation } from 'react-router-dom'
import { Hero } from './landing/sections/Hero'
import { Why } from './landing/sections/Why'
import { Who } from './landing/sections/Who'
import { Where } from './landing/sections/Where'
import { How } from './landing/sections/How'
import { Protection } from './landing/sections/Protection'
import { Invitation } from './landing/sections/Invitation'
import { MobileWaitlistBar } from './landing/sections/MobileWaitlistBar'
import { Wave } from './landing/ui/Story'

// The Splitpost homepage (founder's copy of Jan 2, 2027), following the
// framework Hook, Why, Who, Where, How, then Creator Protection and the
// invitation. The message: content creation can be a career people can plan
// for; what Splitpost stands against is unpredictability.
//
//  HOOK        You want to create full-time. But can you afford to?
//  WHY         You show up consistently. The results don't.
//  WHO         We built Splitpost for you.
//  WHERE       Imagine knowing when you're ready to go full-time.
//  HOW         Making content creation more predictable.
//  PROTECTION  You've spent years building this. We take that seriously.
//  JOIN        the invitation, with the pilot disclosures
//
// Soft waves join the bands of colour, so the page reads as one story. Every
// waitlist button goes to the same place (JOIN_PATH). Every word comes from
// landing/copy.ts. Rules (enforced by src/public/public-site.test.tsx): no
// promise of money, earnings or reach; Connection Points are never money;
// revenue sharing and memberships are always plans; app screens are labelled
// as sample data; AI-generated photos are labelled; the waitlist never
// secures a place.

export function LandingPage() {
  // Links such as /#how: scroll to the section once rendered, and again on
  // every click, even when the address already ends in that #section (each
  // click is a new navigation with its own key, though the hash is the same).
  const { hash, key } = useLocation()
  useEffect(() => {
    if (!hash) return
    const el = document.getElementById(decodeURIComponent(hash.slice(1)))
    if (el) el.scrollIntoView()
  }, [hash, key])

  return (
    <>
      <Hero />
      <Wave from="bg-lp-tint-cobalt" to="fill-white" shape="a" />
      <Why />
      <Wave from="bg-white" to="fill-lp-tint-saffron" shape="b" />
      <Who />
      <Wave from="bg-lp-tint-saffron" to="fill-lp-ink" shape="c" />
      <Where />
      <Wave from="bg-lp-ink" to="fill-white" shape="d" />
      <How />
      <Wave from="bg-white" to="fill-lp-tint-violet" shape="a" />
      <Protection />
      <Wave from="bg-lp-tint-violet" to="fill-lp-tint-sea" shape="b" />
      <Invitation />
      <MobileWaitlistBar />
    </>
  )
}
