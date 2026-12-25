import ChatClient from "@/components/chat/ChatClient";

export const metadata = {
  title: "Assistant IA — AfriLead",
  description:
    "Nova, l'assistant conversationnel local d'AfriLead : réponses fondées sur votre profil, vos instructions et vos prospects.",
};

export default function AssistantPage() {
  return <ChatClient />;
}
