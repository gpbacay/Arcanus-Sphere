// What the landing page says. Every claim here is one the app keeps: the sizes and the parts are the README's, and what
// works offline is what scripts/offline.mjs proves. Change them together.
import { AudioLines, BrainCircuit, Mic, PenLine, type LucideIcon } from "lucide-react";

/** Into Arcanus: a new account, or the sign-in form (app/signup, app/login). */
export const START = "/signup";
export const SIGN_IN = "/login";

export const SECTIONS = [
  { href: "#explore", label: "Explore" },
  { href: "#a-reply", label: "How it answers" },
  { href: "#offline", label: "Offline" },
  { href: "#faq", label: "FAQ" },
];

/** Where each model is described by whoever made it. */
const MODELS = {
  arc1: "https://gpbacay-arcane.vercel.app/docs/arc-1",
  qwen3: "https://huggingface.co/onnx-community/Qwen3-0.6B-ONNX",
  smollm2: "https://huggingface.co/HuggingFaceTB/SmolLM2-135M-Instruct",
  paradee: "https://huggingface.co/sahilmahendrakar/Paradee-8M-v1.2",
  moonshine: "https://huggingface.co/onnx-community/moonshine-tiny-ONNX",
  smolvlm2: "https://huggingface.co/HuggingFaceTB/SmolVLM2-256M-Video-Instruct",
  rfdetr: "https://huggingface.co/Roboflow/rf-detr-seg-nano",
};

/** The foot of the page: where to go, and what Arcanus is made of. */
export const FOOT = [
  { title: "This page", links: SECTIONS },
  {
    title: "Your Arcanus",
    links: [
      { href: START, label: "Get started" },
      { href: SIGN_IN, label: "Sign in" },
    ],
  },
  {
    title: "Built with",
    links: [
      { href: "https://gpbacay-arcane.vercel.app/docs", label: "ARCANE" },
      { href: MODELS.arc1, label: "ARC 1" },
      { href: MODELS.qwen3, label: "Qwen3" },
      { href: MODELS.smollm2, label: "SmolLM2" },
      { href: MODELS.paradee, label: "Paradee" },
      { href: MODELS.moonshine, label: "Moonshine" },
      { href: MODELS.smolvlm2, label: "SmolVLM2" },
      { href: MODELS.rfdetr, label: "RF-DETR" },
    ],
  },
];

/** The models that run on the device, under the hero's button, in the order a message meets them. Hippocampus isn't one of
 *  them: it is a memory, and picks the skill before ARC 1 picks the tool (REPLY says both). */
export const PARTS: { icon: LucideIcon; does: string; name: string; href: string }[] = [
  { icon: Mic, does: "Listens", name: "Moonshine", href: MODELS.moonshine },
  { icon: BrainCircuit, does: "Decides", name: "ARC 1", href: MODELS.arc1 },
  { icon: PenLine, does: "Writes", name: "Qwen3", href: MODELS.qwen3 },
  { icon: AudioLines, does: "Speaks", name: "Paradee", href: MODELS.paradee },
];

/** The rooms of the workbench, each with a picture of it as it runs (public/landing). `span`: its share of a row of 12. */
export const ROOMS: { title: string; body: string; picture: string; alt: string; span: 4 | 6 | 8 }[] = [
  {
    title: "World map",
    body: "Ask the way and it draws it: by car, public transport, foot, bike or plane, with the turns or the flights to take.",
    picture: "map",
    alt: "The world map with a flight drawn from one city to another and the airports marked",
    span: 6,
  },
  {
    title: "Planner",
    body: "Tasks, a calendar, notes and mind maps. Say “remind me tomorrow at 3” and it does, or give it a job to run every morning.",
    picture: "planner",
    alt: "The planner's board with tasks in columns",
    span: 6,
  },
  {
    title: "Graph Engine",
    body: "Your files as a graph you can turn in 3D, and beside it every thought Arcanus has while it works, as it has them.",
    picture: "graph",
    alt: "Files drawn as a 3D graph of connected points, with a list of thoughts beside it",
    span: 8,
  },
  {
    title: "A voice you can interrupt",
    body: "Tap the mic once and just talk. It hears when you have finished, and stops when you cut in.",
    picture: "sphere",
    alt: "Arcanus's sphere: a ball of amber light in turning rings, over a grid",
    span: 4,
  },
  {
    title: "Search engine",
    body: "One search for your files, this computer and the web, in tabs of its own.",
    picture: "search",
    alt: "The search engine listing files found on this device",
    span: 4,
  },
  {
    title: "Code editor",
    body: "Edit its files, or its own source code, with a terminal and version control. The artifacts it makes for you open as tabs.",
    picture: "editor",
    alt: "The code editor with one of Arcanus's own files open",
    span: 8,
  },
];

/** What happens to a message, in order, by who does it, and what the orb beside it does meanwhile (Reply.tsx). */
export const REPLY: { title: string; body: string; doing: "thinking" | "speaking" }[] = [
  {
    title: "Hippocampus and ARC 1 decide",
    body: "Hippocampus matches your message to ones it remembers and picks the skill. ARC 1 picks the tool and reads the details, like the city you named. Together they take about a tenth of a second.",
    doing: "thinking",
  },
  {
    title: "Your device is checked first",
    body: "Time, math and facts about the world's countries come from this device. The web is read when you ask for it, or when a question isn't in its books.",
    doing: "thinking",
  },
  {
    title: "Qwen3 writes the reply",
    body: "It runs on your graphics chip. Where there isn't a suitable one, the smaller SmolLM2 writes on the processor.",
    doing: "thinking",
  },
  { title: "Paradee says it out loud", body: "The words become speech on this device, and the sphere moves with the sound.", doing: "speaking" },
];

export const GUIDES = [
  {
    title: "The first time, with a connection",
    online: true,
    steps: [
      { title: "Make an account", body: "It is kept in this browser. There is no email to give and no server to sign up to." },
      { title: "Let the models arrive", body: "About 760 MB, once. You can talk to the small model while the large one is still on its way." },
      { title: "Install it, if you like", body: "From your browser's address bar, so it opens in a window of its own." },
    ],
  },
  {
    title: "After that, with none",
    online: false,
    steps: [
      { title: "Open it anywhere", body: "The whole app is on your device. It starts with no network and no server." },
      { title: "Ask, talk, plan and write", body: "Replies, voice, files, notes, reminders and the editor work as they did before." },
      { title: "Or stay off on purpose", body: "Offline mode in Settings keeps Arcanus off the internet, even when there is a network." },
    ],
  },
];

export const QUESTIONS = [
  {
    question: "Does what I type leave my device?",
    answer:
      "No. Arcanus answers in your browser, and your conversations and files are kept there. It goes online only for the pages, searches and maps you ask for, and to check a fact it doesn't know. If you add a cloud model of your own in Settings, that provider reads what you send it.",
  },
  {
    question: "What still needs the internet?",
    answer:
      "Web pages and searches, directions along real roads, and map areas you haven't looked at before. Everything else works without it, including 7,000 cities and the airline routes the map plans flights on.",
  },
  {
    question: "What do I need to run it?",
    answer:
      "An up-to-date browser and some free space. With a recent graphics chip and enough memory, in Chrome or Edge, you get Qwen3, the larger model. Without them Arcanus uses SmolLM2 alone, which downloads about 180 MB.",
  },
  {
    question: "Is it as clever as the big cloud assistants?",
    answer:
      "No. Its models are small enough to run on your device, so replies are short and can be wrong. When it can't check a fact, it says so instead of guessing. For harder questions you can connect Claude, ChatGPT or another model with your own key.",
  },
  {
    question: "Can we share one computer?",
    answer: "Yes. Each account has its own conversations, memory and files, so each of you gets an Arcanus of your own. The models are downloaded once for everyone.",
  },
];
