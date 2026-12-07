import { SafeAreaView } from 'react-native';
import { CartBar } from './components/CartBar';
import { CartBarOk } from './components/CartBarOk';

const noop = (): void => undefined;

export default function App() {
  return (
    <SafeAreaView>
      <CartBar onCheckout={noop} onOpenCart={noop} />
      <CartBarOk onCheckout={noop} onOpenCart={noop} />
    </SafeAreaView>
  );
}
