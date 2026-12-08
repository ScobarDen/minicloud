// StatusBadge must translate the status and expose a BEM modifier per status,
// which is what the pulse animation and the color hook onto.
import { mount } from '@vue/test-utils';
import { describe, expect, it } from 'vitest';
import { createAppI18n } from '../i18n';
import StatusBadge from './StatusBadge.vue';

describe('StatusBadge', () => {
  it('renders the translated status with a modifier class', () => {
    const wrapper = mount(StatusBadge, {
      props: { status: 'running' },
      global: { plugins: [createAppI18n('ru')] },
    });

    expect(wrapper.text()).toBe('Работает');
    expect(wrapper.classes()).toContain('status-badge--running');
  });
});
