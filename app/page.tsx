import HomeClient from "./_components/HomeClient";
import { isLiveMode } from "./_lib/swiggy/config";

export default function Page() {
  return <HomeClient live={isLiveMode()} />;
}
