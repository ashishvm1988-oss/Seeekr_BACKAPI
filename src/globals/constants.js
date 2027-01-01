const table_names = {
    users: 'users', // done
    work_experience: 'work_experience',
    education: 'education', // done
    awards: 'awards', // done
    messages: 'messages',
    review: 'review', // done
    categories: 'categories', // done
    search_analytics: 'search_analytics',
    admin_users: 'admin_users', // done
    sub_category: 'sub_category', // done
    click_analytics: 'click_analytics',
    portfolio_images: 'portfolio_images',
    provider_subcategories: 'provider_subcategories',
    subscriptions: 'subscriptions',
    provider_credentials: 'provider_credentials',
    provider_availability: 'provider_availability',
    schedule_bookings: 'schedule_bookings'
}

const user_roles = {
    customer: 'customer',
    provider: 'provider'
}

const subscription_status = {
    trial: 'trial',
    active: 'active',
    past_due: 'past_due',
    cancelled: 'cancelled'
}

// The only two markets Seeekr is live in (Jan 2026). Previously `city` was
// free text, which meant "Bangalore" / "Bengaluru" / "Banglalote" (a plain
// typo) all ended up in the same column — a provider search for exactly
// "Bangalore" silently skipped anyone who hadn't typed that exact string.
// Restricting signup/profile-edit to pick one of these two fixed values
// (enforced here server-side too, not just in the app's UI) means every
// account's city is guaranteed to exactly match what search filters on.
const CITIES = ['Chennai', 'Bangalore']

module.exports = {
    table_names,
    user_roles,
    subscription_status,
    CITIES
}
