"use client";

import { MessageSquareText } from "lucide-react";
import { AssistantChat } from "@/components/assistant/assistant-chat";
import { PageBody, PageHeader } from "@/components/workspace/page-layout";

export default function ChatPage() {
  return (
    <PageBody className="workspace-view-enter">
      <PageHeader icon={MessageSquareText} title="Chat" description="Conversa con el agente del estudio." />
      <AssistantChat variant="page" pathname="/app/chat" headingId="assistant-page-heading" />
    </PageBody>
  );
}
