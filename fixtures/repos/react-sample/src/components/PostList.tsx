// Seeded barrier (2.4.4): every card's link says only "Read more", with nothing around it in source
// that says where it goes. The heading above it may give context on the page (H80): a question.
export interface Post {
  slug: string;
  title: string;
  excerpt: string;
}

export function PostList({ posts }: { posts: Post[] }) {
  return (
    <div className="post-list">
      {posts.map((post) => (
        <div className="post-card" key={post.slug}>
          <h3>{post.title}</h3>
          <div className="post-card__excerpt">{post.excerpt}</div>
          <a href={`/blog/${post.slug}`}>Read more</a>
        </div>
      ))}
    </div>
  );
}
