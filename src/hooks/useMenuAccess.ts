'use client';

import { useMemo } from 'react';
import { useHierarchicalPermissions } from '@/contexts/HierarchicalPermissionContext';
import { MENU_ITEMS, MENU_SECTIONS } from '@/config/menuConfig';
import { determineRoleCategory } from '@/lib/permissions';
import {
  MenuItem,
  MenuContext,
  FilteredMenuResult,
  RoleCategory,
  MenuSection,
} from '@/types/menu';

/**
 * Hook for filtering menu items based on user's role and permissions
 */
export function useMenuAccess(): FilteredMenuResult {
  const {
    permissions,
    hasPermission,
    teamRole,
    currentTeam,
    currentLevel,
    role,
  } = useHierarchicalPermissions();

  // Determine roleCategory from hierarchy level and role name
  const roleCategory = useMemo((): RoleCategory => {
    return determineRoleCategory(permissions, currentLevel, role, teamRole);
  }, [permissions, currentLevel, role, teamRole]);

  // Build menu context
  const menuContext = useMemo(
    (): MenuContext => ({
      teamRole,
      currentTeam,
      roleCategory,
      permissions,
      hierarchyLevel: currentLevel,
    }),
    [teamRole, currentTeam, roleCategory, permissions, currentLevel]
  );

  // Filter menu items based on role and permissions
  const filteredItems = useMemo((): MenuItem[] => {
    return MENU_ITEMS.filter((item) => {
      // Check role category access
      if (!item.allowedRoles.includes(roleCategory)) {
        return false;
      }

      // Check required permission if specified
      if (item.requiredPermission && !hasPermission(item.requiredPermission)) {
        return false;
      }

      // Check multiple permissions if specified
      if (item.requiredPermissions && item.requiredPermissions.length > 0) {
        const permissionCheck = item.requireAllPermissions
          ? item.requiredPermissions.every((p) => hasPermission(p))
          : item.requiredPermissions.some((p) => hasPermission(p));

        if (!permissionCheck) return false;
      }

      // Check custom condition if specified
      if (item.condition && !item.condition(menuContext)) {
        return false;
      }

      return true;
    });
  }, [roleCategory, hasPermission, menuContext]);

  // Group items by section
  const itemsBySection = useMemo((): Record<MenuSection, MenuItem[]> => {
    const result: Record<MenuSection, MenuItem[]> = {
      main: [],
      hierarchy: [],
      services_events: [],
      user_management: [],
      content: [],
      media: [],
      my_team: [],
      system: [],
    };

    filteredItems.forEach((item) => {
      result[item.section].push(item);
    });

    return result;
  }, [filteredItems]);

  // Filter sections to only include those with visible items
  const visibleSections = useMemo(() => {
    return MENU_SECTIONS.filter(
      (section) => itemsBySection[section.id].length > 0
    ).sort((a, b) => a.order - b.order);
  }, [itemsBySection]);

  return {
    sections: visibleSections,
    items: filteredItems,
    itemsBySection,
  };
}

/**
 * Utility hook to check single menu item visibility
 */
export function useMenuItemVisible(menuId: string): boolean {
  const { items } = useMenuAccess();
  return items.some((item) => item.id === menuId);
}

/**
 * Utility hook to get current role category
 */
export function useRoleCategory(): RoleCategory {
  const { permissions, currentLevel, role, teamRole } = useHierarchicalPermissions();
  return determineRoleCategory(permissions, currentLevel, role, teamRole);
}
