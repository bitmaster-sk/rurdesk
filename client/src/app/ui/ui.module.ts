import { A11yModule } from '@angular/cdk/a11y';
import { OverlayModule } from '@angular/cdk/overlay';
import { NgModule } from '@angular/core';
import { ReactiveFormsModule } from '@angular/forms';
import { RouterModule } from '@angular/router';
import {
    IconAlertCircle,
    IconAlertTriangle,
    IconArrowRight,
    IconBookmark,
    IconFileText,
    IconBook2,
    IconCalendar,
    IconChartBar,
    IconChartColumn,
    IconCheck,
    IconChevronDown,
    IconChevronLeft,
    IconChevronRight,
    IconChevronUp,
    IconCircleCheck,
    IconCommand,
    IconCopy,
    IconFlag,
    IconHome,
    IconInfoCircle,
    IconDotsVertical,
    IconKeyboard,
    IconLayoutSidebarLeftCollapse,
    IconLayoutSidebarLeftExpand,
    IconLayoutBoard,
    IconLayoutColumns,
    IconLink,
    IconList,
    IconLoader2,
    IconLogout,
    IconPlayerPause,
    IconPlayerPlay,
    IconPlus,
    IconSearch,
    IconSeparatorVertical,
    IconSettings,
    IconTable,
    IconTrash,
    IconUser,
    IconX,
    IconZoomIn,
    IconZoomOut,
    IconZoomReset,
    TablerIconComponent,
    provideTablerIcons
} from '@tabler/icons-angular';
import { CoreModule } from '../core/core.module';
import { UiCommandPaletteComponent } from './components/command-palette/command-palette.component';
import { UiCommandHelpComponent } from './components/command-help/command-help.component';
import { UiMenuComponent } from './components/menu/menu.component';
import { UiBadgeComponent } from './components/badge/badge.component';
import { UiOdometerComponent } from './components/odometer/odometer.component';
import { UiButtonComponent } from './components/button/button.component';
import { UiChoiceComponent } from './components/choice/choice.component';
import { UiConfirmPopupComponent } from './components/confirm-popup/confirm-popup.component';
import { UiDialogComponent } from './components/dialog/dialog.component';
import { UiLightboxComponent } from './components/lightbox/lightbox.component';
import { UiDividerComponent } from './components/divider/divider.component';
import { UiLoaderComponent } from './components/loader/loader.component';
import { UiMessageComponent } from './components/message/message.component';
import { UiMeterComponent } from './components/meter/meter.component';
import { UiEmptyComponent } from './components/empty/empty.component';
import { UiCalmComponent } from './components/calm/calm.component';
import { UiMessageStackComponent } from './components/message-stack/message-stack.component';
import { UiDrawerComponent } from './components/drawer/drawer.component';
import { UiPopoverComponent } from './components/popover/popover.component';
import { UiSaveStatusChipComponent } from './components/save-status/save-status-chip.component';
import { UiSheetGrabComponent } from './components/sheet-grab/sheet-grab.component';
import { UiSplitPaneComponent } from './components/split-pane/split-pane.component';
import { UiStepperComponent } from './components/stepper/stepper.component';
import { UiSaveStatusDirective } from './directives/save-status.directive';
import { UiFlipListDirective } from './directives/flip-list.directive';
import { UiListboxComponent } from './components/select/listbox.component';
import { UiMultiSelectComponent } from './components/select/multiselect.component';
import { UiOptionPanelComponent } from './components/select/option-panel.component';
import { UiDateRangeSelectComponent } from './components/date-range-select/date-range-select.component';
import { UiDaySelectComponent } from './components/day-select/day-select.component';
import { UiSelectComponent } from './components/select/select.component';
import { UiTagComponent } from './components/tag/tag.component';
import { UiToggleButtonComponent } from './components/toggle-button/toggle-button.component';
import { UiTooltipComponent } from './components/tooltip/tooltip.component';
import { UiTableSortDirective } from './components/table/table-sort.directive';
import { UiSortColumnDirective } from './components/table/sort-column.directive';
import { UiActivatableDirective } from './directives/activatable.directive';
import { UiCheckboxDirective } from './directives/checkbox.directive';
import { UiColorDirective } from './directives/color.directive';
import { UiConfirmDirective } from './directives/confirm.directive';
import { UiDatepickerDirective } from './directives/datepicker.directive';
import { UiInputDirective } from './directives/input.directive';
import { UiTextareaDirective } from './directives/textarea.directive';
import { UiToggleDirective } from './directives/toggle.directive';
import { UiTooltipDirective } from './directives/tooltip.directive';
import { UiListDetailDirective } from './components/side-panel/list-detail.directive';
import { UiSidePanelComponent } from './components/side-panel/side-panel.component';
import { UiSidePanelItemComponent } from './components/side-panel/components/side-panel-item/side-panel-item.component';
import { UiSidePanelRowComponent } from './components/side-panel/components/side-panel-row/side-panel-row.component';
import { UiSidePanelSectionComponent } from './components/side-panel/components/side-panel-section/side-panel-section.component';
import { UiSidePanelShowComponent } from './components/side-panel/components/side-panel-show/side-panel-show.component';

@NgModule({
    declarations: [
        UiCommandPaletteComponent,
        UiCommandHelpComponent,
        UiButtonComponent,
        UiConfirmPopupComponent,
        UiDividerComponent,
        UiLoaderComponent,
        UiMessageComponent,
        UiMeterComponent,
        UiEmptyComponent,
        UiCalmComponent,
        UiMessageStackComponent,
        UiDrawerComponent,
        UiTagComponent,
        UiBadgeComponent,
        UiOdometerComponent,
        UiOptionPanelComponent,
        UiSelectComponent,
        UiDateRangeSelectComponent,
        UiDaySelectComponent,
        UiMultiSelectComponent,
        UiListboxComponent,
        UiChoiceComponent,
        UiToggleButtonComponent,
        UiPopoverComponent,
        UiMenuComponent,
        UiSheetGrabComponent,
        UiTooltipComponent,
        UiDialogComponent,
        UiLightboxComponent,
        UiSaveStatusChipComponent,
        UiSplitPaneComponent,
        UiStepperComponent,
        UiTableSortDirective,
        UiSortColumnDirective,
        UiConfirmDirective,
        UiSaveStatusDirective,
        UiFlipListDirective,
        UiInputDirective,
        UiTextareaDirective,
        UiActivatableDirective,
        UiCheckboxDirective,
        UiColorDirective,
        UiToggleDirective,
        UiDatepickerDirective,
        UiListDetailDirective,
        UiSidePanelComponent,
        UiSidePanelSectionComponent,
        UiSidePanelRowComponent,
        UiSidePanelItemComponent,
        UiSidePanelShowComponent,
        UiTooltipDirective
    ],
    imports: [
        ReactiveFormsModule,
        CoreModule,
        OverlayModule,
        A11yModule,
        RouterModule,
        TablerIconComponent
    ],
    exports: [
        UiCommandPaletteComponent,
        UiCommandHelpComponent,
        UiConfirmDirective,
        UiDividerComponent,
        UiLoaderComponent,
        UiMessageComponent,
        UiMeterComponent,
        UiEmptyComponent,
        UiCalmComponent,
        UiMessageStackComponent,
        UiDrawerComponent,
        UiButtonComponent,
        UiTagComponent,
        UiBadgeComponent,
        UiOdometerComponent,
        UiSelectComponent,
        UiDateRangeSelectComponent,
        UiDaySelectComponent,
        UiMultiSelectComponent,
        UiListboxComponent,
        UiChoiceComponent,
        UiToggleButtonComponent,
        UiPopoverComponent,
        UiMenuComponent,
        UiSheetGrabComponent,
        UiDialogComponent,
        UiLightboxComponent,
        UiSplitPaneComponent,
        UiStepperComponent,
        UiTableSortDirective,
        UiSortColumnDirective,
        UiSaveStatusDirective,
        UiFlipListDirective,
        UiInputDirective,
        UiTextareaDirective,
        UiActivatableDirective,
        UiCheckboxDirective,
        UiColorDirective,
        UiToggleDirective,
        UiDatepickerDirective,
        UiListDetailDirective,
        UiSidePanelComponent,
        UiSidePanelSectionComponent,
        UiSidePanelRowComponent,
        UiSidePanelItemComponent,
        UiSidePanelShowComponent,
        UiTooltipDirective
    ],
    providers: [
        provideTablerIcons({
            IconChevronDown,
            IconChevronLeft,
            IconChevronRight,
            IconChevronUp,
            IconLoader2,
            IconX,
            IconZoomIn,
            IconZoomOut,
            IconZoomReset,
            IconInfoCircle,
            IconCircleCheck,
            IconAlertTriangle,
            IconAlertCircle,
            IconCommand,
            IconCopy,
            IconArrowRight,
            IconUser,
            IconFlag,
            IconLink,
            IconSettings,
            IconPlus,
            IconSearch,
            IconSeparatorVertical,
            IconList,
            IconTable,
            IconLayoutBoard,
            IconLayoutColumns,
            IconBookmark,
            IconFileText,
            IconBook2,
            IconCalendar,
            IconChartBar,
            IconChartColumn,
            IconLogout,
            IconHome,
            IconKeyboard,
            IconDotsVertical,
            IconLayoutSidebarLeftCollapse,
            IconLayoutSidebarLeftExpand,
            IconCheck,
            IconTrash,
            IconPlayerPlay,
            IconPlayerPause
        })
    ]
})
export class UiModule {}
