import { useState } from 'react';
import { useNavigate } from 'react-router-dom';

// Correct pattern: the select only remembers the choice; the Go button loads the store.
export function StoreJumpOk() {
  const navigate = useNavigate();
  const [store, setStore] = useState('london');
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        navigate(`/stores/${store}`);
      }}
    >
      <label>
        Visit a store
        <select value={store} onChange={(event) => setStore(event.target.value)}>
          <option value="london">London</option>
          <option value="paris">Paris</option>
          <option value="berlin">Berlin</option>
        </select>
      </label>
      <button type="submit">Go to store</button>
    </form>
  );
}
