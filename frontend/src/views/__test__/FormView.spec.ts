import { describe, it, expect, beforeEach, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import FormView from '../FormView.vue'
import { useConfigStore } from '@/stores/config.store'
import { ToggleSwitch } from 'primevue'
import { nextTick } from 'vue'
import { synchronizeService } from '@/services/synchronize.service'

describe('FormView', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
    const configStore = useConfigStore()
    configStore.sources = [
      { name: 'src', url: 'https://localhost/geonetwork/', has_datafeeder: true },
    ]
    configStore.destinations = [
      {
        name: 'dest',
        gs_url: 'https://localhost/geoserver/',
        gn_url: 'https://localhost/geonetwork/',
        has_datafeeder: true,
      },
    ]
  })

  it('renders properly', () => {
    const wrapper = mount(FormView)
    expect(wrapper.text()).toContain('Synchronization of datasets between platforms')
  })

  it('hides the Datafeeder option when the source has no Datafeeder configuration', () => {
    const configStore = useConfigStore()
    configStore.sources[0].has_datafeeder = false

    const wrapper = mount(FormView)

    expect(wrapper.text()).not.toContain('Import with Datafeeder')
  })

  it('requires and locks all synchronization options when Datafeeder is enabled', async () => {
    const wrapper = mount(FormView)
    const vm = wrapper.vm as unknown as {
      parameters: {
        copy_meta: boolean
        copy_layers: boolean
        copy_styles: boolean
        copy_data: boolean
      }
    }

    vm.parameters.copy_meta = false
    vm.parameters.copy_layers = false
    vm.parameters.copy_styles = false
    vm.parameters.copy_data = true
    await nextTick()

    expect(vm.parameters).toMatchObject({
      copy_meta: true,
      copy_layers: true,
      copy_styles: true,
      copy_data: true,
    })
    const synchronizationOptions = wrapper.findAllComponents(ToggleSwitch).slice(1, 4)
    expect(synchronizationOptions.every((option) => option.props('readonly'))).toBe(true)
    expect(synchronizationOptions.every((option) => !option.props('disabled'))).toBe(true)
  })

  it('disables Datafeeder when the destination has no Datafeeder configuration', () => {
    const configStore = useConfigStore()
    configStore.destinations[0].has_datafeeder = false

    const wrapper = mount(FormView)
    const datafeederToggle = wrapper.findAllComponents(ToggleSwitch)[0]

    expect(datafeederToggle.props('disabled')).toBe(true)
    expect(wrapper.text()).toContain('Datafeeder is not configured for the selected destination')
  })

  it('disables Datafeeder when a database final table is missing', async () => {
    const wrapper = mount(FormView)
    const vm = wrapper.vm as unknown as {
      datafeederIntegrityLink: {
        configured: boolean
        found: boolean
        integrity_link_id: string
        import_type: string
        table_name: string
        eligible: boolean
        ineligible_reason: string
      } | null
    }

    vm.datafeederIntegrityLink = {
      configured: true,
      found: true,
      integrity_link_id: 'integrity-link-id',
      import_type: 'database',
      table_name: 'roads',
      eligible: false,
      ineligible_reason: 'database_final_table_missing',
    }
    await nextTick()

    const datafeederToggle = wrapper.findAllComponents(ToggleSwitch)[0]
    expect(datafeederToggle.props('disabled')).toBe(true)
    expect(wrapper.text()).toContain('The database final table is not available in Datafeeder')
  })

  it('shows preview errors without opening the confirmation step', async () => {
    const configStore = useConfigStore()
    configStore.sources[0].has_datafeeder = false
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    vi.spyOn(synchronizeService, 'getCopyPreview').mockRejectedValue(
      new Error('Preview failed with HTTP 500'),
    )
    const wrapper = mount(FormView)
    const vm = wrapper.vm as unknown as {
      selectedDataset: {
        uuid: string
        resourceTitleObject: { default: string }
        resourceAbstractObject: { default: string }
      }
      confirmation: boolean
      onFormSubmit: () => Promise<void>
    }
    vm.selectedDataset = {
      uuid: 'metadata-uuid',
      resourceTitleObject: { default: 'Test dataset' },
      resourceAbstractObject: { default: 'Test dataset description' },
    }

    await vm.onFormSubmit()
    await nextTick()

    expect(vm.confirmation).toBe(false)
    expect(wrapper.text()).toContain('Unable to load synchronization preview')
    expect(wrapper.text()).toContain('Preview failed with HTTP 500')
  })
})
