// Correct pattern: a component the page imports renders the <title>.
import { ContactHead } from '../../components/ContactHead';

export default function ContactPage() {
  return (
    <main>
      <ContactHead />
      <h1>Contact us</h1>
    </main>
  );
}
