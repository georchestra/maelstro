<script setup lang="ts">
import LogsReport from '@/components/LogsReport.vue'
import { datafeederService, type DatafeederIntegrityLink } from '@/services/datafeeder.service'
import type { SearchResult } from '@/services/geonetworkSearch.service'
import {
  synchronizeService,
  type CopyPreview,
  type CopyResponse,
  type SynchronizeParams,
} from '@/services/synchronize.service'
import { useConfigStore } from '@/stores/config.store'
import { useDatasetsStore } from '@/stores/datasets.store'
import { Form, FormField } from '@primevue/forms'
import {
  AutoComplete,
  Button,
  Checkbox,
  Message,
  Panel,
  ProgressSpinner,
  Select,
  ToggleSwitch,
  type AutoCompleteCompleteEvent,
} from 'primevue'
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'

const includeHarvested = ref(false)
const confirmation = ref(false)

const configStore = useConfigStore()
const source = ref(configStore.sources.length ? configStore.sources[0] : undefined)

const errors = ref<Record<string, string>>({})

const { t } = useI18n()

const datasetsStore = useDatasetsStore()
const optionLabel = (option: SearchResult) => option.resourceTitleObject.default
const onComplete = (event: AutoCompleteCompleteEvent) => {
  if (source.value) {
    datasetsStore.search(source.value.name, event.query, includeHarvested.value)
  }
}
const selectedDataset = ref<SearchResult | null>(null)
const datafeederIntegrityLink = ref<DatafeederIntegrityLink | null>(null)
const checkingDatafeeder = ref(false)

const parameters = ref({
  src_name: source.value ? source.value.name : '',
  dst_name: configStore.destinations.length == 1 ? configStore.destinations[0].name : '',
  copy_meta: true,
  copy_layers: true,
  copy_styles: true,
  copy_data: false,
  dry_run: false,
})

const sourceHasDatafeeder = computed(
  () => configStore.getSourceByName(parameters.value.src_name)?.has_datafeeder === true,
)
const destinationHasDatafeeder = computed(
  () =>
    configStore.destinations.find((destination) => destination.name === parameters.value.dst_name)
      ?.has_datafeeder === true,
)

watch([selectedDataset, () => parameters.value.src_name], async ([dataset, sourceName]) => {
  parameters.value.copy_data = false
  datafeederIntegrityLink.value = null

  if (!dataset?.uuid || !sourceHasDatafeeder.value) {
    return
  }

  checkingDatafeeder.value = true
  try {
    datafeederIntegrityLink.value = await datafeederService.findByMetadataUuid(
      sourceName,
      dataset.uuid,
    )
  } finally {
    checkingDatafeeder.value = false
  }
})

watch(
  () => parameters.value.dst_name,
  () => {
    if (!destinationHasDatafeeder.value) {
      parameters.value.copy_data = false
    }
  },
)

watch(
  () => parameters.value.copy_data,
  (enabled) => {
    if (enabled) {
      parameters.value.copy_meta = true
      parameters.value.copy_layers = true
      parameters.value.copy_styles = true
    }
  },
)

const copyPreview = ref<CopyPreview>({
  geonetwork_resources: [],
  geoserver_resources: [],
})

const copyResponse = ref<CopyResponse | null>(null)
const previewError = ref<string | null>(null)

const synchronizeParams = computed(
  () =>
    ({
      ...parameters.value,
      metadataUuid: selectedDataset.value?.uuid,
    }) as unknown as SynchronizeParams,
)

const onFormSubmit = async () => {
  errors.value = {}
  previewError.value = null
  if (!selectedDataset.value?.uuid) {
    errors.value.metadataUuid = t('Dataset is mandatory')
  }
  if (!parameters.value.dst_name) {
    errors.value.dst_name = t('Destination is mandatory')
  }
  if (Object.keys(errors.value).length) {
    return
  }

  try {
    copyPreview.value = await synchronizeService.getCopyPreview(synchronizeParams.value)
  } catch (error) {
    console.error(error)
    previewError.value =
      error instanceof Error ? error.message : t('Unexpected synchronization preview error')
    return
  }

  confirmation.value = true
}

const isRunning = ref(false)
const synchronizationError = ref<string | null>(null)

const confirm = async () => {
  isRunning.value = true
  copyResponse.value = null
  synchronizationError.value = null
  const params = {
    ...parameters.value,
    metadataUuid: selectedDataset.value?.uuid,
  } as unknown as SynchronizeParams

  try {
    copyResponse.value = await synchronizeService.synchronize(params)
  } catch (error) {
    console.error(error)
    synchronizationError.value =
      error instanceof Error ? error.message : t('Unexpected synchronization error')
  } finally {
    isRunning.value = false
  }
}

const logs = computed(() => copyResponse.value?.operations || copyPreview.value.operations || [])

const synchronizationMessage = computed(() => {
  if (synchronizationError.value) {
    return `${t('Synchronization failed')}: ${synchronizationError.value}`
  }
  if (!copyResponse.value) {
    return null
  }
  if (copyResponse.value.successful) {
    return t('Synchronization completed successfully')
  }
  const info = copyResponse.value.info
  const detail = info?.err || info?.message || copyResponse.value.summary
  return `${t('Synchronization failed')} [HTTP ${copyResponse.value.status_code}]: ${String(detail)}`
})

const backToForm = () => {
  confirmation.value = false
  copyResponse.value = null
}

const metaLogs = computed(() => logs.value.filter((l) => l.data_type == 'Meta'))

const layerLogs = computed(() => logs.value.filter((l) => l.data_type == 'Layer'))

const styleLogs = computed(() => logs.value.filter((l) => l.data_type == 'Style'))
const datafeederLogs = computed(() => logs.value.filter((l) => l.data_type == 'Datafeeder'))

const metaSuccessful = computed(() => metaLogs.value.some((l) => l.status == 'OK'))
const layerSuccessful = computed(() => layerLogs.value.some((l) => l.status == 'OK'))
const styleSuccessful = computed(() => styleLogs.value.some((l) => l.status == 'OK'))
const datafeederSuccessful = computed(() => datafeederLogs.value.some((l) => l.status == 'OK'))
const metaFailed = computed(() => metaLogs.value.some((l) => l.status != 'OK'))
const layerFailed = computed(() => layerLogs.value.some((l) => l.status != 'OK'))
const styleFailed = computed(() => styleLogs.value.some((l) => l.status != 'OK'))

const hasMeta = computed(() =>
  copyPreview.value.geonetwork_resources?.some((gn) => gn.metadata.length > 0),
)
const hasLayers = computed(() =>
  copyPreview.value.geoserver_resources?.some((gs) => gs.layers.length > 0),
)
const hasStyles = computed(() =>
  copyPreview.value.geoserver_resources?.some((gs) => gs.styles.length > 0),
)

const success = computed(() => {
  if (copyResponse.value) {
    return copyResponse.value.successful
  }
  return (
    (metaSuccessful.value ||
      layerSuccessful.value ||
      styleSuccessful.value ||
      datafeederSuccessful.value) &&
    (!hasMeta.value || metaSuccessful.value) &&
    (!hasLayers.value || layerSuccessful.value) &&
    (!hasStyles.value || styleSuccessful.value)
  )
})
</script>

<template>
  <div class="my-12 w-4xl max-w-4xl mx-auto">
    <div class="text-4xl mb-10">
      {{ $t('Synchronization of datasets between platforms') }}
    </div>

    <div v-if="!confirmation">
      <Form class="flex flex-col gap-5" @submit="onFormSubmit">
        <div name="src_name" class="flex gap-5 items-center">
          <label for="src_name" class="w-36">{{ $t('Source platform') }}</label>
          <Select
            id="src_name"
            name="src_name"
            v-model="parameters.src_name"
            :options="configStore.sources.map((d) => d.name)"
            placeholder=""
            disabled
          />
          <Message v-if="errors.src_name" severity="error">{{ errors.src_name }}</Message>
        </div>

        <div class="flex gap-5 items-center">
          <label class="w-36 inline-block">&nbsp;</label>
          <label for="includeHarvested">{{ $t('Include harvested datasets') }}</label>
          <Checkbox inputId="includeHarvested" v-model="includeHarvested" binary />
        </div>

        <div class="flex flex-col gap-1">
          <div class="flex gap-5 items-center">
            <label for="metadataUuid" class="w-36">{{ $t('Source dataset') }}</label>
            <AutoComplete
              id="metadataUuid"
              v-model="selectedDataset"
              :suggestions="datasetsStore.results"
              :optionLabel="optionLabel"
              @complete="onComplete"
              size="large"
              scrollHeight="30rem"
              fluid
              class="grow"
              @update:model-value="delete errors.metadataUuid"
            />
            <Button icon="pi pi-delete-left" @click="selectedDataset = null" severity="secondary" />
            <Message v-if="errors.metadataUuid" class="min-w-[300px]" severity="error">{{
              errors.metadataUuid
            }}</Message>
          </div>
          <div class="ml-[164px]">
            <a
              v-if="selectedDataset?.uuid"
              :href="configStore.getMetadataUrl(source!, selectedDataset?.uuid)"
              target="_blank"
              class="text-blue-600 dark:text-blue-500 hover:underline"
              >{{ configStore.getMetadataUrl(source!, selectedDataset?.uuid) }}</a
            >
          </div>
          <div class="ml-[164px]">
            {{ selectedDataset?.resourceAbstractObject?.default }}
          </div>
        </div>
        <div name="dst_name" class="flex gap-5 items-center">
          <label for="dst_name" class="w-36">{{ $t('Target platform') }}</label>
          <Select
            id="dst_name"
            name="dst_name"
            v-model="parameters.dst_name"
            :options="configStore.destinations.map((d) => d.name)"
            placeholder=""
          />
          <Message v-if="errors.dst_name" severity="error">{{ errors.dst_name }}</Message>
        </div>
        <FormField v-if="sourceHasDatafeeder" name="copy_data" class="flex gap-5 items-center mt-3">
          <label for="copy_data" class="w-36">{{ $t('Import with Datafeeder') }}</label>
          <ToggleSwitch
            id="copy_data"
            placeholder=""
            v-model="parameters.copy_data"
            :disabled="
              checkingDatafeeder ||
              !destinationHasDatafeeder ||
              !datafeederIntegrityLink ||
              !datafeederIntegrityLink.eligible
            "
          />
          <Message v-if="!destinationHasDatafeeder" severity="warn">
            {{ $t('Datafeeder is not configured for the selected destination') }}
          </Message>
          <Message v-else-if="checkingDatafeeder" severity="secondary">
            {{ $t('Checking Datafeeder availability') }}
          </Message>
          <Message
            v-else-if="
              datafeederIntegrityLink?.ineligible_reason === 'database_final_table_missing'
            "
            severity="warn"
          >
            {{ $t('The database final table is not available in Datafeeder') }}
          </Message>
          <Message v-else-if="datafeederIntegrityLink?.eligible" severity="success">
            {{ $t('Dataset found in Datafeeder') }}
          </Message>
          <Message v-else-if="selectedDataset" severity="warn">
            {{ $t('Dataset not found in Datafeeder') }}
          </Message>
        </FormField>
        <div class="mt-3 flex flex-col gap-3">
          <FormField name="copy_meta" class="flex gap-5 items-center">
            <label for="copy_meta" class="w-36">{{ $t('Metadata') }}</label>
            <ToggleSwitch
              id="copy_meta"
              placeholder=""
              v-model="parameters.copy_meta"
              :readonly="parameters.copy_data"
            />
          </FormField>
          <FormField name="copy_layers" class="flex gap-5 items-center">
            <label for="copy_layers" class="w-36">{{ $t('Layers') }}</label>
            <ToggleSwitch
              id="copy_layers"
              placeholder=""
              v-model="parameters.copy_layers"
              :readonly="parameters.copy_data"
            />
          </FormField>
          <FormField name="copy_styles" class="flex gap-5 items-center">
            <label for="copy_styles" class="w-36">{{ $t('Styles') }}</label>
            <ToggleSwitch
              id="copy_styles"
              placeholder=""
              v-model="parameters.copy_styles"
              :readonly="parameters.copy_data"
            />
          </FormField>
        </div>
        <Button type="submit" :label="$t('Synchronize')" class="mt-5" />
        <Message v-if="previewError" severity="error" :closable="false">
          {{ $t('Unable to load synchronization preview') }}: {{ previewError }}
        </Message>
      </Form>
    </div>

    <div v-else>
      <div>
        <div class="mt-4 font-semibold">
          {{ $t('Following data and metadata will be copied:') }}
        </div>

        <div
          v-if="parameters.copy_data && copyPreview.datafeeder"
          class="mt-4 p-4 border rounded shadow"
        >
          <div class="font-semibold">{{ $t('Datafeeder preview') }}</div>
          <div class="my-1">
            {{ $t('Integrity link:') }} {{ copyPreview.datafeeder.integrity_link_id }}
          </div>
          <div class="my-1">{{ $t('Import type:') }} {{ copyPreview.datafeeder.import_type }}</div>
          <div class="my-1">{{ $t('Table:') }} {{ copyPreview.datafeeder.table_name || '-' }}</div>
          <div class="my-1">{{ $t('Planned action:') }} {{ copyPreview.datafeeder.action }}</div>
          <LogsReport v-if="datafeederLogs.length" :logs="datafeederLogs"></LogsReport>
        </div>

        <div v-for="(geonetwork, index) in copyPreview.geonetwork_resources || []" :key="index">
          <div v-if="geonetwork.metadata.length > 0" class="mt-4 p-4 border rounded shadow">
            <div class="my-1">{{ $t('Source:') }} {{ geonetwork.src }}</div>
            <div class="my-1">{{ $t('Destination:') }} {{ geonetwork.dst }}</div>
            <Panel toggleable :collapsed="true">
              <template #header>
                <div>
                  <div class="my-1">
                    {{ $t('Metadata:') }}{{ metaSuccessful ? ' ✅' : metaFailed ? ' ❌' : '' }}
                  </div>
                  <ul v-for="(metadata, index) in geonetwork.metadata" :key="index">
                    <li class="list-disc ml-4">{{ metadata.title }}</li>
                  </ul>
                </div>
              </template>
              <LogsReport v-if="logs.length" :logs="metaLogs"></LogsReport>
            </Panel>
          </div>
        </div>

        <div v-for="(server, index) in copyPreview.geoserver_resources || []" :key="index">
          <div
            v-if="server.layers.length > 0 || server.styles.length > 0"
            class="mt-4 p-4 border rounded shadow"
          >
            <div class="my-1">{{ $t('Source:') }} {{ server.src }}</div>
            <div class="my-1">{{ $t('Destination:') }} {{ server.dst }}</div>
            <Panel v-if="server.layers.length > 0" toggleable :collapsed="true">
              <template #header>
                <div>
                  <div class="my-1">
                    {{ $t('Layers:') }}{{ layerSuccessful ? ' ✅' : layerFailed ? ' ❌' : '' }}
                  </div>
                  <ul v-for="layer in server.layers" :key="layer">
                    <li class="list-disc ml-4">{{ layer }}</li>
                  </ul>
                </div>
              </template>
              <LogsReport v-if="logs.length" :logs="layerLogs"></LogsReport>
            </Panel>
            <Panel v-if="server.styles.length > 0" toggleable :collapsed="true">
              <template #header>
                <div>
                  <div class="my-1">
                    {{ $t('Styles:') }}{{ styleSuccessful ? ' ✅' : styleFailed ? ' ❌' : '' }}
                  </div>
                  <ul v-for="style in server.styles" :key="style">
                    <li class="list-disc ml-4">{{ style }}</li>
                  </ul>
                </div>
              </template>
              <LogsReport v-if="logs.length" :logs="styleLogs"></LogsReport>
            </Panel>
          </div>
        </div>

        <div class="mt-4 flex justify-between items-center">
          <Button :label="$t('Go back to form')" severity="secondary" @click.stop="backToForm" />
          <ProgressSpinner v-if="isRunning" class="w-8 h-8" strokeWidth="8" fill="transparent" />
          <Button :label="$t('Confirm')" @click.stop="confirm" :disabled="isRunning" />
        </div>
        <Message
          v-if="synchronizationMessage"
          class="mt-4"
          :severity="copyResponse?.successful ? 'success' : 'error'"
          :closable="false"
        >
          {{ synchronizationMessage }}
        </Message>
      </div>

      <div class="mt-5" v-if="logs.length">
        <Panel toggleable :collapsed="true">
          <template #header>
            <div class="my-1">{{ success ? $t('Success') + ' ✅' : $t('Failure') + ' ❌' }}</div>
          </template>
          <div v-if="!success">
            <div v-if="copyPreview.info?.err">
              {{ copyPreview.info?.err }} [{{ copyPreview.info?.status_code }}]<br />
              {{ copyPreview.info?.server }}
            </div>
            <div v-else>
              {{ copyResponse?.info?.err }} [{{ copyResponse?.status_code }}]<br />
              {{ copyResponse?.info?.server }}
            </div>
          </div>
          <LogsReport :logs="logs"></LogsReport>
        </Panel>
      </div>
    </div>
  </div>
</template>
