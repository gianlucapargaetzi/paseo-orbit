// What a phone takes away from the screen: the strip Paseo leaves under it.
import { type RefObject, useCallback, useState } from "react";
import { Dimensions, Platform, type View } from "react-native";

/** The largest strip taken to be a safe area; anything bigger is something else. */
const MAX_GAP = 60;

/**
 * Paseo pads every plugin screen above the home indicator in its own colour. This is that
 * strip's height, measured, so the orbit can be drawn over it. Zero where there is none.
 */
export function useBottomGap(area: RefObject<View | null>): { gap: number; measure(): void } {
  const [gap, setGap] = useState(0);
  const measure = useCallback(() => {
    if (Platform.OS === "web") return;
    area.current?.measureInWindow((_x, y, _width, height) => {
      const below = Math.round(Dimensions.get("window").height - y - height);
      if (height > 0) setGap(below > 0 && below <= MAX_GAP ? below : 0);
    });
  }, [area]);
  return { gap, measure };
}
