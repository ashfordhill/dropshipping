import Typography from "@mui/material/Typography";
import type { ReactNode } from "react";

// A deliberately small markdown subset for policy pages: "#" and "##" headings, paragraphs,
// "- " lists and **bold**. It builds React elements, never HTML strings, so brand
// copy cannot inject markup.

function inline(text: string): ReactNode[] {
  return text.split(/(\*\*[^*]+\*\*)/g).map((part, index) =>
    part.startsWith("**") && part.endsWith("**") ? <strong key={index}>{part.slice(2, -2)}</strong> : part,
  );
}

export function Markdown({ source }: { source: string }) {
  const blocks = source.replace(/\r\n/g, "\n").trim().split(/\n{2,}/);
  const nodes: ReactNode[] = [];
  blocks.forEach((block, index) => {
    const lines = block.split("\n");
    const heading = /^(#{1,2})\s+(.*)$/.exec(lines[0] ?? "");
    if (heading && lines.length === 1) {
      // The page title is the single h1, so every markdown heading renders as an h2
      // and heading levels never skip.
      nodes.push(
        <Typography key={index} variant="h2" component="h2" sx={{ fontSize: "1.375rem", mt: 3, mb: 1 }}>
          {inline(heading[2] ?? "")}
        </Typography>,
      );
    } else if (lines.every((line) => line.startsWith("- "))) {
      nodes.push(
        <Typography key={index} component="ul" sx={{ pl: 3, my: 1 }}>
          {lines.map((line, i) => (
            <li key={i}>{inline(line.slice(2))}</li>
          ))}
        </Typography>,
      );
    } else {
      nodes.push(
        <Typography key={index} sx={{ my: 1.5 }}>
          {inline(lines.join(" "))}
        </Typography>,
      );
    }
  });
  return <>{nodes}</>;
}
