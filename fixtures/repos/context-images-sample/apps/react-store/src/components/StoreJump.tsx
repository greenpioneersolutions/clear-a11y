import { useNavigate } from 'react-router-dom';

// Barrier (3.2.2): choosing a store loads its page at once (a "jump menu").
export function StoreJump() {
  const navigate = useNavigate();
  const goToStore = (event) => {
    navigate(`/stores/${event.target.value}`);
  };
  return (
    <label>
      Visit a store
      <select onChange={goToStore}>
        <option value="london">London</option>
        <option value="paris">Paris</option>
        <option value="berlin">Berlin</option>
      </select>
    </label>
  );
}
