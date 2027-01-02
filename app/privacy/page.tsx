'use client'

import Link from 'next/link'
import { LegalPageShell, LegalH2 as H2, LegalP as P, LegalUl as Ul } from '@/components/LegalPageShell'
import { SUPPORT_EMAIL, SUPPORT_MAILTO } from '@/lib/contact'

// Keep this in step with what the app actually does. Apple compares it with
// the App Store privacy answers, so a new kind of data, a new provider, or a
// new place something is shown publicly means an edit here and a new date.

const linkClass = 'text-accent underline underline-offset-[3px]'
const Email = () => <a href={SUPPORT_MAILTO} className={linkClass}>{SUPPORT_EMAIL}</a>

export default function PrivacyPage() {
  return (
    <LegalPageShell title="Privacy Policy" updated="Last updated: January 1, 2027">
      <P>This Privacy Policy explains what Gigl (&quot;Gigl,&quot; &quot;we,&quot; &quot;us,&quot; or &quot;our&quot;) collects when you use the Gigl website and app (the &quot;Service&quot;), how we use it, who we share it with, and the choices you have.</P>

      <H2>1. Information You Give Us</H2>
      <Ul>
        <li><strong>Your account.</strong> How you sign in: your phone number, with a code we text you; your Google account; or an email address and password. Also your username, display name, and, if you add them, a profile photo and a profile song. With email or Google, the part of your address before the @ starts out as your username and display name, which are public until you change them.</li>
        <li><strong>What you post.</strong> The shows you log; your performance, venue, and crowd ratings; reviews and highlight tags; photos and videos; your Battle Mode picks; comments, likes, and reactions; the people and the artists and venues you follow; the people you tag as having gone with you; and the artists you keep from Gigl Wrapped.</li>
        <li><strong>Shows you save.</strong> Upcoming shows you save, so we can remind you to review them. Saving a show with a phone account also records that you agreed to a text asking you to review it afterwards.</li>
        <li><strong>Shows you add.</strong> Details of shows you submit to Gigl&apos;s search.</li>
        <li><strong>Reports and blocks.</strong> Reports you file about content, and the accounts you block.</li>
        <li><strong>Messages to us.</strong> Anything you send to our support email, and what you send in the &quot;Talk to Gigl&quot; chat: your messages, a screenshot if you attach one, and how many stars you give Gigl. With a chat message we also save the page you were on and your browser and device type, so we can look into problems. People on the Gigl team read and answer the chat; it isn&apos;t an AI.</li>
      </Ul>

      <H2>2. Information Collected Automatically</H2>
      <Ul>
        <li><strong>Visit counts.</strong> When you open Gigl, your browser stores a random ID, and we record that a visit happened and whether you arrived from a Gigl QR code, a shared profile link, or directly. Scanning a Gigl QR code also sets a cookie holding a random ID for one year, so a repeat scan isn&apos;t counted twice. When you sign up, we note on your account which of those three ways you first arrived. When you tap Get tickets, we record which show it was for, with the same random ID.</li>
        <li><strong>Your location, if you allow it.</strong> The &quot;Near me&quot; filters in show search and the feed ask your browser for your location. The feed uses it only on your device. For show search, your device rounds it to about a kilometer before sending it with a search, and we use it only to find shows near you. We don&apos;t store it in our database. Your device remembers your most recent location so the filter loads quickly, and our hosting provider&apos;s request logs may hold the rounded location briefly.</li>
        <li><strong>Photos, if you use them to find shows.</strong> Gigl can find shows you&apos;ve been to from when and where your photos were taken. On the website, your device reads the date and location saved in each photo you pick. In the iPhone app, it reads them from the photos and videos you let Gigl see: your whole library, or only the ones you choose. The app asks us for the shows in the months and general areas, about 60 miles across, where you have photos, and matches them on your phone. To look up a particular night, which the website does for every night and the app does only for older ones when you tap to check them, your device sends that night&apos;s date, a place rounded to about a kilometer, and how many photos were taken there. The photos themselves never leave your device unless you add them to a log. We don&apos;t store what&apos;s sent in our database, though our providers&apos; request logs may hold it briefly.</li>
        <li><strong>Technical information.</strong> Like any website, our hosting provider receives your IP address, browser type, and the pages you request, and keeps them in logs for a short time for security and troubleshooting.</li>
        <li><strong>Storage on your device.</strong> Gigl keeps some things in your browser&apos;s local storage: settings like your search city and festival, a copy of the feed so it opens quickly, and logs that haven&apos;t finished sending, so a bad connection can&apos;t lose them.</li>
      </Ul>
      <P>We don&apos;t use advertising cookies or third-party analytics, and we don&apos;t track you across other websites or apps.</P>

      <H2>3. Your Contacts</H2>
      <P>&quot;Find friends&quot; is switched off for now. When it is on, it lets you pick contacts to see which of them are on Gigl. Your device turns each phone number into a one-way hash before sending it. We compare those hashes with our members&apos; numbers in memory and don&apos;t store them, so nothing is kept about anyone who isn&apos;t on Gigl.</P>
      <P>If someone who has your phone number uses Find friends, they can learn that you have a Gigl account. To be left out of contact matching, email us at <Email />.</P>

      <H2>4. How We Use Information</H2>
      <Ul>
        <li>To run the Service: signing you in; showing your logs, ratings, and profile; building rankings and the feed; and features like search, reminders, and tagging.</li>
        <li>To send texts: sign-in codes, and, in the days after a show you saved, one text asking you to review it. You can stop them any time by replying STOP.</li>
        <li>To keep Gigl safe: reviewing reports, starring out slurs in reviews and comments, refusing some names and usernames, removing content that breaks our <Link href="/terms" className={linkClass}>Terms of Service</Link>, and preventing abuse.</li>
        <li>To understand and improve Gigl, for example by counting visits and sign-ups.</li>
        <li>To contact you about your account when we need to.</li>
      </Ul>
      <P>We do not sell or rent your personal information, and we don&apos;t use it for advertising.</P>

      <H2>5. What Other People Can See</H2>
      <P>Gigl is a public, social app. Anyone, including people without an account, can see your username, display name, profile photo, profile song, logged shows, upcoming shows you&apos;ve saved, ratings, reviews, highlight tags, photos and videos, Battle Mode record, comments and reactions, who you follow and who follows you, and the logs you&apos;ve been tagged on. Please don&apos;t post anything you don&apos;t want seen publicly.</P>
      <P>The upcoming shows you save are listed on your profile under &quot;Going to&quot;, along with anyone you follow each other with who has saved the same show.</P>
      <P>These stay private: your phone number or email address, the artists and venues you follow, the accounts you block, the reports you file, the notifications you turn off, and your chat with the Gigl team. If you share an invite to a show you&apos;ve saved, anyone with that link sees the show and the names and photos of people going, including yours unless the invite is anonymous. Someone you report isn&apos;t told who reported them, and someone you block isn&apos;t told either.</P>
      <P>When you tag someone, their username appears on your log, and your log appears under &quot;Tagged in&quot; on their profile. Anyone tagged can remove the tag from their own profile. Once either person has blocked the other, they stop following each other and can&apos;t follow or tag each other.</P>
      <P>While you&apos;re signed in, a block also keeps your logs and comments out of each other&apos;s feed, comments, ratings lists, and shared review links. It doesn&apos;t make anything private: profile pages and the page of reviews for a show are public, so someone you&apos;ve blocked can still see your logs there, as can anyone who isn&apos;t signed in.</P>

      <H2>6. Service Providers</H2>
      <P>We use these providers to run Gigl. They process data on our behalf, under their own terms and privacy policies:</P>
      <Ul>
        <li><strong>Supabase</strong>: stores accounts, posts, photos, and videos, and handles sign-in.</li>
        <li><strong>Vercel</strong>: hosts the Service.</li>
        <li><strong>Prelude</strong>: sends sign-in codes by text message, and so receives your phone number.</li>
        <li><strong>Anthropic</strong>: reads the artist and song names off the Spotify Wrapped or Apple Music Replay screenshots you add in Gigl Wrapped, and so receives those screenshots. We don&apos;t store them.</li>
      </Ul>
      <P>Review texts are sent by someone on the Gigl team from their own phone, so your number, the message, and any reply also pass through their phone, its messaging app, and their carrier.</P>
      <P>If you choose Continue with Google, Google signs you in and shares your name, email address, and a link to your profile picture with us, under Google&apos;s own privacy policy.</P>
      <P>Show listings come from Ticketmaster, setlist.fm, and venues&apos; own websites, and Gigl Wrapped looks up song credits with MusicBrainz and Deezer. Our servers send them search terms such as artist, venue, and song names, cities, and dates, never your personal information. Artist photos load directly from Ticketmaster&apos;s image servers and a few from Deezer&apos;s, which, like any site you load an image from, see your device&apos;s IP address.</P>
      <P>Profile songs come from Deezer. When you search for one, our server sends Deezer the words you typed, not who you are. Song covers and the 30-second previews then load directly from Deezer&apos;s servers, so Deezer sees the IP address of anyone who searches for a song or plays a preview.</P>
      <P>We may also disclose information when the law requires it, to protect someone&apos;s safety, or as part of a merger, acquisition, or sale of Gigl.</P>

      <H2>7. Data Retention &amp; Deletion</H2>
      <P>We keep your account information and content for as long as your account is open. You can delete your account at any time from inside Gigl: tap the gear on your profile, then <strong>Delete account</strong>, or go to <Link href="/delete-account" className={linkClass}>gigl.space/delete-account</Link>. This immediately deletes your profile, phone number or email address, profile photo, logged shows, ratings, reviews, photos and videos, comments, reactions, follows, tags, saved shows, and your chat with the Gigl team, screenshots included. Shows you added to Gigl&apos;s search stay listed, without your name attached. Reports you made about other people&apos;s content are kept, without your name, as a record of what we reviewed. If we texted you about a show, that conversation may still be on the phone of the person who sent it; email us and we&apos;ll delete it.</P>
      <P>If you can&apos;t sign in, you can ask us to delete your account at <Email />. Copies in our providers&apos; backups and logs expire on their own schedules, and some information may be kept where the law requires it or to prevent fraud and abuse.</P>

      <H2>8. Your Choices &amp; Rights</H2>
      <Ul>
        <li>Edit or delete your logs, reviews, photos, and profile photo in the app, and untag yourself from &quot;Tagged in&quot;.</li>
        <li>Block anyone, and report content that breaks our Terms, from the &bull;&bull;&bull; menu beside it. To see who you&apos;ve blocked or unblock them, tap the gear on your profile, then Blocked people.</li>
        <li>Turn off &quot;Near me&quot; in search, or deny location access in your browser or device settings.</li>
        <li>Choose which photos the iPhone app can see, or none, in your phone&apos;s settings.</li>
        <li>Turn kinds of notification off, and the review texts, in Settings: tap the gear on your profile. Replying STOP to a review text stops those too.</li>
        <li>Remove a saved show to take it off your public profile.</li>
        <li>Choose not to use Find friends; we never read your contacts unless you pick them.</li>
      </Ul>
      <P>To get a copy of your data, correct it, or be left out of contact matching, email us at <Email />. Depending on where you live, for example California, the EU, or the UK, you may have further rights to access, correct, delete, or move your data, or to object to how we use it. We&apos;ll honor those requests, and won&apos;t treat you differently for making them.</P>

      <H2>9. Children&apos;s Privacy</H2>
      <P>Gigl is not directed to children under 13 (or the relevant minimum age in your jurisdiction), and we do not knowingly collect personal information from children under that age. If you believe a child has provided us with personal information, please contact us so we can remove it.</P>

      <H2>10. Data Security</H2>
      <P>We take reasonable measures to protect your information, but no method of transmission or storage is completely secure. We cannot guarantee absolute security.</P>

      <H2>11. Where Your Data Is Stored</H2>
      <P>Gigl and its providers store and process data in the United States. If you use Gigl from elsewhere, your information is transferred to the United States.</P>

      <H2>12. Changes to This Policy</H2>
      <P>We may update this Privacy Policy from time to time. If we make material changes, we will update the &quot;Last updated&quot; date above and, where appropriate, provide additional notice.</P>

      <H2>13. Contact Us</H2>
      <P>Questions about this Privacy Policy can be directed to: <Email /></P>
    </LegalPageShell>
  )
}
