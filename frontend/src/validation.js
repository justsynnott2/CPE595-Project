/* Match the API's field limits and provide labels students see in the forms. */
window.PlannerValidation = (() => {
  function requiredText(errors, name, value, label, maxLength) {
    if (!value.trim()) errors[name] = `Enter ${label}.`;
    else if (value.trim().length > maxLength) errors[name] = `Use ${maxLength} characters or fewer.`;
  }

  function assignment(values, badHours) {
    const errors = {};
    requiredText(errors, 'title', values.title, 'an assignment title', 120);
    requiredText(errors, 'course', values.course, 'a course name', 60);
    if (!values.due_date) errors.due_date = 'Choose a due date.';
    const hours = Number(values.actual_hrs);
    if (badHours || (values.actual_hrs !== '' && (!Number.isFinite(hours) || hours < 0 || hours > 1000))) {
      errors.actual_hrs = 'Enter a number from 0 to 1,000 hours, or leave this blank.';
    }
    return errors;
  }

  function commitment(values) {
    const errors = {};
    requiredText(errors, 'title', values.title, 'a commitment title', 120);
    const timePattern = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
    if (!timePattern.test(values.start_time)) errors.start_time = 'Choose a valid start time.';
    if (!timePattern.test(values.end_time)) errors.end_time = 'Choose a valid end time.';
    else if (!errors.start_time && values.end_time <= values.start_time) errors.end_time = 'Choose an end time after the start time.';
    return errors;
  }

  return { assignment, commitment };
})();
