import { useEffect } from 'react'
import { useLocation } from 'react-router-dom'
import { Hero } from './landing/sections/Hero'
import { Why } from './landing/sections/Why'
import { Who } from './landing/sections/Who'
import { Where } from './landing/sections/Where'
import { How } from './landing/sections/How'
import { Invitation } from './landing/sections/Invitation'
import { MobileWaitlistBar } from './landing/sections/MobileWaitlistBar'
import { Wave } from './landing/ui/Story'

// The Splitpost homepage (rebuild of Dec 29, founder-approved draft),
// following the framework Hook, Why, Who, Where, How, then the invitation:
//
//  HOOK    Content creation feels like a job. It's time it paid like one.
//  WHY     You work like a professional. You're paid like it's a hobby.
//  WHO     For people with something worth sharing.
//  WHERE   Create with a plan, not a guess. (the 50:50 vision)
//  HOW     Simple, fair, predictable.
//  JOIN    the invitation, with the pilot disclosures
//
// Each section ends with a bridge line into the next, and soft waves join
// the bands of colour, so the page reads as one story. Every call to action
// goes to the same place (JOIN_PATH). Every word comes from landing/copy.ts.
// Rules (enforced by src/public/public-site.test.tsx): no promise of money,
// earnings or reach; Connection Points are never money; revenue sharing is
// always a plan; app screens are labelled as sample data; AI-generated
// photos are labelled; the waitlist never secures a place.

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
      <Wave from="bg-white" to="fill-lp-tint-sea" shape="a" />
      <Invitation />
      <MobileWaitlistBar />
    </>
  )
}
