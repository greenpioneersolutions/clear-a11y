// Correct pattern: generateMetadata builds the title from the product.
type Props = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: Props) {
  const { id } = await params;
  return { title: `Product ${id} | Sample shop` };
}

export default async function ProductPage({ params }: Props) {
  const { id } = await params;
  return (
    <main>
      <h1>Product {id}</h1>
    </main>
  );
}
