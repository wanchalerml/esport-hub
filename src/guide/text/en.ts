/** User guide — English */
import type { GuideText } from "../topics";

export const guide: GuideText = {
  title: "User guide",
  intro: "Get started with AaiixZ Arena step by step, with screenshots (screenshots show sample data)",
  toc: "Contents",
  legalNote: "For details on personal data, terms and community guidelines, see the pages below",
  topics: {
    login: {
      title: "Sign up / Log in",
      steps: [
        "Tap \"Continue with Google\" to sign in with your Google account",
        "Or enter your email and tap \"Send login link\", then open the link in the email · The first time, enter your date of birth, username and country zone",
      ],
    },
    install: {
      title: "Install the app on your phone",
      steps: [
        "Android / Chrome: tap \"Install app\" in the bar at the top of the chat page, then confirm",
        "iPhone / iPad (Safari): tap the Share button, then choose \"Add to Home Screen\" · If you opened the page from LINE or Facebook, copy the link and open it in Chrome/Safari first",
      ],
    },
    friends: {
      title: "Add friends",
      steps: [
        "Open the \"Friends\" tab and tap \"+ Add friend\" at the top → have your friend scan your QR code, or tap \"Share link\" to send it via LINE/WhatsApp",
        "Or type @username in the search box, then tap \"Add friend\"",
        "When a friend sends you a request, tap \"Accept\" and the chat opens right away",
      ],
    },
    chat: {
      title: "Chat, stickers and photos",
      steps: [
        "Type a message in the box at the bottom and tap \"Send\" · Blue ✓✓ = the other person has read it",
        "Tap {smile} to send a sticker or {camera} to send a photo · Tap one of your own messages to edit or delete it",
      ],
    },
    group: {
      title: "Create a group chat",
      steps: [
        "On the chat page, tap the {square-pen} button in the bottom-right corner, then choose \"New group\"",
        "Select 2–9 friends, name the group, then tap \"Create group\" · Tap {ellipsis} in the group to see members, add friends or leave the group",
      ],
    },
    server: {
      title: "Create servers, rooms and invite links",
      steps: [
        "Open the \"Servers\" tab, enter a name and tap create · Or tap \"Discover servers\" to join a public server",
        "Inside a server, admins can add rooms and create invite links to send to friends",
      ],
    },
    calls: {
      title: "Voice / video calls and voice rooms",
      steps: [
        "In a direct chat, tap {phone} for a voice call or {video} for a video call",
        "In a server room, tap {volume-2} to join the group voice room",
      ],
    },
    games: {
      title: "Games and looking for group (LFG)",
      steps: [
        "The \"Games\" tab shows popular games in your zone · Tap a game to see its details",
        "On a game page, post an LFG, add your rank/play time, then wait for people to join · Posts expire automatically",
      ],
    },
    language: {
      title: "Change language and country zone",
      steps: ["Go to \"Settings\", pick a language under Language, and change your country zone in your profile details"],
    },
    safety: {
      title: "Safety",
      steps: [
        "In a chat, tap {ellipsis} to block or report · Tap a message and choose \"Report\" to flag inappropriate content",
        "Accounts under 18 never receive messages from strangers · Users aged 13–19 in the Thailand zone need a parent's or guardian's consent by email before using the app",
      ],
    },
    data: {
      title: "Download your data / Delete your account",
      steps: ["In \"Settings\", tap \"Download my data\" to get a file of your data, or tap \"Delete my account\" and type to confirm"],
    },
    assistant: {
      title: "AI assistant: voice, files and video call",
      steps: [
        "Tap the pinned \"AI assistant\" row at the top of your chats · tap the assistant's name in the chat header to rename it · turn memory on/off or delete it in Settings → AI assistant",
        "Tap {mic} next to the text box to talk by voice (speak and the assistant answers out loud; tap again to stop) · tap {paperclip} to attach a photo, a PDF (up to 10 pages) or a text file for the assistant to read",
        "Tap {ai-video} in the chat header to video call the assistant · turn on your camera and ask, e.g. \"What is this?\" — it looks at one still image per question (under-18 accounts don't send camera images to the AI)"
      ],
    },
  },
};
