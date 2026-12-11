import { useActor } from '@xstate/react';
import { BackHandler } from 'react-native';
import { createCallbackLogic, createMachine } from 'xstate';

import { settings } from './preferences';

const handleAndroidBack = createCallbackLogic({
  run: ({ sendBack }) => {
    const listener = BackHandler.addEventListener('hardwareBackPress', () => {
      sendBack({ type: 'back' });
      return true;
    });
    return () => listener.remove();
  },
});

const onboarding = createMachine({
  id: 'onboarding',
  initial: 'check',
  states: {
    check: {
      always: () => settings.shouldOnboard() ? { target: 'welcome' } : { target: 'done' },
    },
    welcome: {
      entry: (_, enq) => enq(settings.setPreference, 'onboarding', 'started'),
      on: { next: { target: 'connect' } },
    },
    connect: { invoke: { src: handleAndroidBack }, on: { next: { target: 'routine' }, back: { target: 'welcome' } } },
    routine: { invoke: { src: handleAndroidBack }, on: { next: { target: 'done' }, back: { target: 'connect' } } },
    done: { type: 'final' },
  },
  on: {
    skip: { target: '.done' },
  },
});

export function useOnboarding() {
  const [snapshot, send] = useActor(onboarding);
  const step = snapshot.matches('welcome') ? 'welcome' : snapshot.matches('connect') ? 'connect' : 'routine';
  return {
    step,
    done: snapshot.matches('done'),
    next() {
      if (step === 'routine') settings.setPreference('onboarding', 'complete');
      send({ type: 'next' });
    },
    back() { send({ type: 'back' }); },
    skip() {
      settings.setPreference('onboarding', 'complete');
      send({ type: 'skip' });
    },
  };
}
