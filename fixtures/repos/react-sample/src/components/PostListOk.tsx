// Correct patterns (2.4.4): the link text says where it goes, a visually hidden span completes
// "Read more" with the post's title, or the sentence around the link gives its purpose.
import type { Post } from './PostList';

export function PostListOk({ posts }: { posts: Post[] }) {
  return (
    <div className="post-list">
      {posts.map((post) => (
        <div className="post-card" key={post.slug}>
          <h3>{post.title}</h3>
          <div className="post-card__excerpt">{post.excerpt}</div>
          <a href={`/blog/${post.slug}`}>
            Read more<span className="visually-hidden"> about {post.title}</span>
          </a>
        </div>
      ))}
      <p>
        Our <a href="/blog">blog archive</a> lists older posts. To get new posts by email,{' '}
        <a href="/subscribe">click here</a>.
      </p>
    </div>
  );
}
