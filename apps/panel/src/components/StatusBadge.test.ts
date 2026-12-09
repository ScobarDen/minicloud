// StatusBadge должен переводить статус и выставлять BEM-модификатор для каждого
// статуса: именно к нему привязаны анимация пульсации и цвет.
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
