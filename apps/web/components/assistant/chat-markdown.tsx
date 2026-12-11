"use client";

import { Children, isValidElement, memo, type ReactNode } from "react";
import { Copy } from "lucide-react";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { Button } from "@/components/ui/button";

function plainText(node: ReactNode): string {
  return Children.toArray(node).map((child) =>
    typeof child === "string" || typeof child === "number" ? String(child)
      : isValidElement<{ children?: ReactNode }>(child) ? plainText(child.props.children) : "",
  ).join("");
}

const plugins = [remarkGfm];

export const ChatMarkdown = memo(function ChatMarkdown({ children, onCopy }: { children: string; onCopy: (text: string) => void }) {
  return (
    <div className="min-w-0 wrap-anywhere [&_a]:text-primary [&_a]:underline [&_a]:underline-offset-3 [&_blockquote]:rounded-md [&_blockquote]:bg-muted [&_blockquote]:p-3 [&_code:not(pre_code)]:rounded [&_code:not(pre_code)]:bg-muted [&_code:not(pre_code)]:px-1 [&_h1]:text-base [&_h2]:text-base [&_h3]:text-sm [&_:is(h1,h2,h3)]:font-semibold [&_li]:ps-1 [&_ol]:list-decimal [&_ol]:ps-5 [&_ul]:list-disc [&_ul]:ps-5 [&_td]:border [&_td]:p-2 [&_th]:border [&_th]:p-2 [&>*+*]:mt-3">
      <Markdown
        skipHtml
        remarkPlugins={plugins}
        disallowedElements={["img", "input"]}
        components={{
          a: ({ href, children }) => <a href={href} target="_blank" rel="noreferrer">{children}</a>,
          h1: ({ children }) => <h3>{children}</h3>,
          h2: ({ children }) => <h3>{children}</h3>,
          table: ({ children }) => <div className="overflow-x-auto"><table className="border-collapse">{children}</table></div>,
          pre: ({ children }) => (
            <div className="min-w-0 overflow-hidden rounded-lg border bg-muted">
              <div className="flex items-center justify-between border-b px-3 py-1 text-xs text-muted-foreground">
                <span>Código</span>
                <Button type="button" size="icon-sm" variant="ghost" aria-label="Copiar código" onClick={() => onCopy(plainText(children))}>
                  <Copy aria-hidden="true" />
                </Button>
              </div>
              <pre className="overflow-x-auto p-3 font-mono text-xs">{children}</pre>
            </div>
          ),
        }}
      >{children}</Markdown>
    </div>
  );
});