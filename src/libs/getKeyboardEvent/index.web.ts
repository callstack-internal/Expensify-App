import type GetKeyboardEvent from './types';

const getKeyboardEvent: GetKeyboardEvent = (nativeEvent) => (typeof KeyboardEvent !== 'undefined' && nativeEvent instanceof KeyboardEvent ? nativeEvent : undefined);

export default getKeyboardEvent;
