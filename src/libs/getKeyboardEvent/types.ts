import type {WebElement} from '@src/types/utils/PlatformTypes';

/** Returns a key event's `nativeEvent` when it is a DOM keyboard event. react-native-web passes one on web; native never does. */
type GetKeyboardEvent = (nativeEvent: unknown) => WebElement<KeyboardEvent> | undefined;

export default GetKeyboardEvent;
