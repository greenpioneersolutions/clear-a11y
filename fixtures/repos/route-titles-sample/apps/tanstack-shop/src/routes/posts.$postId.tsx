// Correct pattern: rendered inside /posts, whose head gives the title.
import { createFileRoute } from '@tanstack/react-router';

export const Route = createFileRoute('/posts/$postId')({
  component: Post,
});

function Post() {
  return <article>A trail note.</article>;
}
