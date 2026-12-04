import type { Metadata } from 'next';
import HomeClient from './HomeClient';

export const metadata: Metadata = {
  title: "Panic Design | AI-Driven Edge Chaos Gateway Console",
  description: "Controlled HTTP resilience experiments with AI-assisted configuration, audit logs, and modeled network paths.",
  openGraph: {
    title: "Panic Design | AI-Driven Edge Chaos Gateway Console",
    description: "Controlled HTTP resilience experiments with AI-assisted configuration, audit logs, and modeled network paths.",
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title: "Panic Design | AI-Driven Edge Chaos Gateway Console",
    description: "Controlled HTTP resilience experiments with AI-assisted configuration, audit logs, and modeled network paths.",
  },
};

export default function Home() {
  return <HomeClient />;
}
